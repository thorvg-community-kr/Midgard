// Odin walked down from the start on Ymir's brow (seed 5) by the keys, in the real app, until he stops: where he stands
// and why, at the widest desktop view. node studies/arena/south.browser.mjs [out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.argv[2] ?? 'artifacts/refactor/brow-fixes');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ arena: true })));
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 0; });
  const frames = (n, step = 1 / 30) => page.evaluate(({ n, step }) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += step)); }, { n, step });
  await frames(4);
  const newGame = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(newGame.x + newGame.w / 2, newGame.y + newGame.h / 2);
  await frames(10, 0.16);
  await page.keyboard.press('Escape');
  await frames(40, 0.16);
  await page.mouse.move(1380, 860);
  const where = () => page.evaluate(async () => {
    const shape = await import('/packages/engine/src/brow-shape.ts'), t = goldfantasy.app.gameSession.game.town, o = t.folk[0];
    const { u, v } = shape.browUV(shape.browOf(t.world), o.position.x, o.position.y);
    return { u: +u.toFixed(1), v: +v.toFixed(1), atRim: t.odinAtRim > 0 };
  });
  const start = await where();
  // Down the screen: S and D together walk straight down on the slanted land.
  await page.keyboard.down('KeyS');
  for (let i = 0; i < 30; i++) await frames(10);
  await page.keyboard.up('KeyS');
  await frames(20);
  const end = await where();
  await page.evaluate(async () => {
    const state = await import('/apps/web/src/native/game-app-state.ts'), g = goldfantasy.app.gameSession.game;
    g.camera.zoom = state.widestZoom(g);
    g.zoomGoal = g.camera.zoom;
  });
  await frames(30);
  await page.screenshot({ path: resolve(out, 'south-edge.png') });
  console.log(JSON.stringify({ start, end }));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
