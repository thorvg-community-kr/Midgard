/** The ending in the real app: `?epilogue=` stages a shore and plays it, a press skips to the sheet, its buttons lead on. */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const root = resolve(import.meta.dirname, '../..');
let server, browser;
try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'epilogue-probe',
        configureServer(vite) {
          vite.middlewares.use('/epilogue-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end('<!doctype html><link rel="stylesheet" href="/apps/web/src/native/native.css"><canvas id="world"></canvas>');
          });
        },
      },
    ],
  });
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack ?? String(e)));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/epilogue-probe`);
  await page.evaluate(async () => {
    const [{ startNativeGame }, { parseLaunchQuery }] = await Promise.all([
      import('/apps/web/src/native/bootstrap.ts'),
      import('/apps/web/src/native/launch-options.ts'),
    ]);
    const options = parseLaunchQuery(new URLSearchParams('epilogue=125,48,3'));
    const runtime = await startNativeGame(document.querySelector('#world'), options, 'gl', undefined, false);
    window.probe = { runtime, time: 0 };
  });
  const frames = (count, dt = 0.1) =>
    page.evaluate(([count, dt]) => {
      const { runtime } = window.probe;
      for (let i = 0; i < count; i++) runtime.host.render((window.probe.time += dt));
    }, [count, dt]);
  const game = (expression) =>
    page.evaluate((expression) => new Function('game', 'app', `return ${expression}`)(window.probe.runtime.app.gameSession?.game, window.probe.runtime.app), expression);
  const press = (id) =>
    page.evaluate((id) => {
      const c = window.probe.runtime.app.gameSession.game.context,
        b = c.controls.find((x) => x.id === id).bounds;
      c.pointerDown(b.x + b.w / 2, b.y + b.h / 2);
      c.pointerUp(b.x + b.w / 2, b.y + b.h / 2);
    }, id);
  const controls = () => game('game.context.controls.map((c) => c.id)');
  await frames(4);
  assert.ok(await game('!!game.ending'), 'The launch parameter plays the ending');
  assert.ok(await game('game.town.peace'), 'The war is over: no group sets out');
  assert.ok(await game("app.command('session.ended')"), 'A run that has ended is not saved or continued');
  await frames(30);
  assert.equal(await game('game.town.beasts.filter((m) => m.raider && m.health > 0).length'), 0, 'The horde crumbles');
  assert.ok((await controls()).includes('ending/skip') && !(await controls()).includes('saga-again'), 'A press skips; the sheet waits');
  await press('ending/skip');
  await frames(25);
  const shown = await controls();
  assert.ok(shown.includes('saga-again') && shown.includes('saga-title'), `Skipping reaches the sheet: ${shown.join(', ')}`);
  assert.ok(await game('game.renderer.ending.sea === 1 && game.renderer.ending.land === 1'), 'Skipped, the sea is blue and the land alive');
  assert.ok(await game('game.town.folk.every((p) => p.health <= 0 || Math.hypot(p.position.x - game.ending.places.get(p.id).x, p.position.y - game.ending.places.get(p.id).y) < 1.5)'),
    'Skipped, everyone stands in the row on the shore');
  await press('saga-again');
  await frames(4);
  assert.ok(await game('!game.ending') && (await game("app.command('scene.is-game')")), 'Begin again starts an ordinary new game');
  assert.deepEqual(errors, []);
  console.log('epilogue: launch, crumble, skip, sheet and Begin again pass');
} finally {
  await browser?.close();
  await server?.close();
}
