/**
 * Odin's buttons on a phone: hidden until a long press on Odin, in portrait and landscape, English and Korean.
 * Writes captures and a probe of the long press to artifacts/refactor/opus-touchmenu/.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, 'artifacts/refactor/opus-touchmenu');
await mkdir(output, { recursive: true });
const shots = [];
const probe = [];
let server, browser;
try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'touch-menu-probe',
        configureServer(vite) {
          vite.middlewares.use('/touch-menu-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/apps/web/src/native/native.css"><canvas id="world"></canvas>',
            );
          });
        },
      },
    ],
  });
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [width, height] of [[390, 844], [844, 390]])
    for (const locale of ['EN', 'KR']) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const cdp = await context.newCDPSession(page);
      const touch = (type, points) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })) });
      const delivered = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const frames = (count = 2) =>
        page.evaluate((count) => {
          for (let i = 0; i < count; i++) {
            window.probe.runtime.app.dirty = true;
            const { app, host } = window.probe.runtime,
              seconds = ++window.probe.frame / 60;
            if (i >= count - 2) host.render(seconds);
            else app.render(host.width, host.height, seconds);
          }
        }, count);
      const ids = () => page.evaluate(() => window.probe.game.context.controls.map((c) => c.id).filter((id) => id.startsWith('odin/')));
      const state = () =>
        page.evaluate(() => ({
          open: window.probe.game.arcOpen,
          walking: !!window.probe.game.town.odinDirection || window.probe.odin.moving(),
        }));
      const tag = `${width}x${height}-${locale.toLowerCase()}`;
      const shot = async (name, note) => {
        const file = `${tag}-${name}.png`;
        await page.screenshot({ path: `${output}/${file}` });
        shots.push({ file, width, height, locale, name, note, controls: await ids() });
      };
      const onOdin = (dx = 0, dy = -16) =>
        page.evaluate(
          async ([dx, dy]) => {
            const { odinFeet } = await import('/apps/web/src/native/odin-arc.ts');
            const feet = odinFeet(window.probe.game);
            return { x: feet.x + dx, y: feet.y + dy };
          },
          [dx, dy],
        );
      const tap = async (id) => {
        const p = await page.evaluate((id) => {
          const c = window.probe.game.context.controls.find((c) => c.id === id);
          if (!c) throw Error(`Missing control ${id}`);
          return { x: c.bounds.x + c.bounds.w / 2, y: c.bounds.y + c.bounds.h / 2 };
        }, id);
        await page.touchscreen.tap(p.x, p.y);
        await frames(16);
      };
      /** Holds a finger at `at` for `seconds`, wobbling it by `wobble` pixels each sixth of a second. */
      const hold = async (at, seconds, wobble = 0, lift = true) => {
        await touch('touchStart', [[at.x, at.y]]);
        await delivered();
        const steps = Math.round(seconds * 6);
        for (let i = 0; i < steps; ++i) {
          const a = (i * 2.4) % (2 * Math.PI);
          if (wobble) {
            await touch('touchMove', [[at.x + Math.cos(a) * wobble, at.y + Math.sin(a) * wobble]]);
            await delivered();
          }
          await frames(10);
        }
        if (lift) {
          await touch('touchEnd', []);
          await delivered();
          await frames(2);
        }
      };
      try {
        await page.addInitScript(() => localStorage.setItem('midgard.guide', JSON.stringify({ focus: true, cards: false })));
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/touch-menu-probe`);
        await page.evaluate(async (locale) => {
          (await import('/packages/localization/src/index.ts')).storeLocale(locale);
          const [{ startNativeGame }, { Tool }, { Camera, project }, { ensureOdin }, { makeSprout, treeSpecies, firstSproutDeed }] = await Promise.all([
            import('/apps/web/src/native/bootstrap.ts'),
            import('/packages/engine/src/game-tools.ts'),
            import('/packages/engine/src/geometry.ts'),
            import('/packages/engine/src/odin-player.ts'),
            import('/packages/engine/src/sprouts.ts'),
          ]);
          const runtime = await startNativeGame(document.querySelector('#world'), { titleScreen: false, world: 'Random', seed: 5 }, 'gl', undefined, false);
          const game = runtime.app.game;
          game.paused = true;
          const town = game.town,
            odin = ensureOdin(town),
            start = town.map().camp();
          odin.position = town.grid.nearestWalkable(start);
          for (let i = 0; i < 4; i++)
            makeSprout(town, treeSpecies(town.map(), Math.floor(start.x), Math.floor(start.y), 0), town.grid.nearestWalkable({ x: start.x + 2 + i * 0.6, y: start.y + 2 }));
          town.told.push(firstSproutDeed);
          town.editHour(11);
          const at = project(odin.position.x, odin.position.y);
          game.setView(new Camera(at.x, at.y, 2.6));
          window.probe = { runtime, game, odin, Tool, frame: 0 };
          runtime.app.services.frameTime = () => window.probe.frame / 60;
        }, locale);
        await frames(40);
        await shot('1-hidden', 'The arc hidden: nothing of Odin\'s buttons stands.');
        // During the long press: a quarter second in, the finger still on Odin.
        const at = await onOdin();
        await touch('touchStart', [[at.x, at.y]]);
        await delivered();
        await frames(15);
        await shot('2-pressing', 'A quarter second into a long press on Odin: no joystick under the finger, nothing shown yet.');
        await frames(25);
        await shot('3-shown', 'Half a second in: the arc shows, the finger still down.');
        await touch('touchEnd', []);
        await delivered();
        await frames(16);
        await shot('4-shown-released', 'The finger lifted: the whole arc stands.');
        await hold(at, 0.8);
        await shot('5-hidden-again', 'A second long press hides it again.');
        // Tool in hand: the arc shown, Build, the tent.
        await hold(at, 0.8);
        await tap('odin/build');
        await tap('global/card-pick-Tent');
        await frames(16);
        await shot('6-tool-in-hand', 'The tent in hand: the arc has stepped aside; the panel keeps Place, Rotate and Cancel.');
        await tap('placement-cancel');
        await frames(8);
        await shot('7-tool-put-down', 'Cancel puts the tent down; the arc stays hidden until the next long press.');

        // The long press, probed.
        if (locale === 'EN') {
          const row = { size: `${width}x${height}`, cases: [] };
          const run = async (name, point, seconds, wobble) => {
            const before = await state();
            await hold(point, seconds, wobble, false);
            const held = await state();
            await touch('touchEnd', []);
            await delivered();
            await frames(2);
            const after = await state();
            row.cases.push({ name, toggled: after.open !== before.open, walked: held.walking || after.walking });
            await page.evaluate(() => {
              window.probe.game.town.odinDirection = undefined;
              window.probe.game.arcOpen = false;
            });
            await frames(4);
          };
          await run('still on Odin, 0.6 s', await onOdin(), 0.6, 0);
          await run('on Odin, 0.3 s (a tap-length touch)', await onOdin(), 0.3, 0);
          await run('wobbling 4 px on Odin, 0.6 s', await onOdin(), 0.6, 4);
          await run('wobbling 8 px on Odin, 0.6 s', await onOdin(), 0.6, 8);
          await run('wobbling 14 px on Odin, 0.6 s', await onOdin(), 0.6, 14);
          await run('40 px beside Odin, 0.6 s', await onOdin(40, -10), 0.6, 0);
          await run('on his hat, 0.6 s', await onOdin(0, -60), 0.6, 0);
          await run('100 px below Odin, 0.6 s', await onOdin(0, 100), 0.6, 0);
          // Steering: pushed from about Odin, then held still in its push.
          const s = await onOdin(0, 30);
          await touch('touchStart', [[s.x, s.y]]);
          await delivered();
          await touch('touchMove', [[s.x + 40, s.y]]);
          await delivered();
          await frames(50);
          const steering = await state();
          await touch('touchEnd', []);
          await delivered();
          await frames(4);
          row.cases.push({ name: 'steering from beside Odin, then held 0.8 s', toggled: steering.open, walked: steering.walking });
          // A long press, then the finger slides away before it lifts.
          const p = await onOdin();
          await hold(p, 0.6, 0, false);
          await touch('touchMove', [[p.x + 60, p.y]]);
          await delivered();
          await frames(10);
          const slid = await state();
          await touch('touchEnd', []);
          await delivered();
          await frames(4);
          row.cases.push({ name: 'long press, then slid 60 px before lifting', toggled: slid.open, walked: slid.walking });
          probe.push(row);
        }
      } finally {
        if (errors.length) probe.push({ size: tag, errors });
        await page.evaluate(() => window.probe?.runtime.dispose()).catch(() => {});
        await context.close();
      }
    }
  await writeFile(`${output}/captures.json`, JSON.stringify({ shots, probe }, null, 2));
  console.log(JSON.stringify(probe, null, 2));
} finally {
  await browser?.close();
  await server?.close();
}
