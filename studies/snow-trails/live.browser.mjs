// The real game from a frost day's start: how much snow lies as the minutes pass and how many prints lie while Odin walks.
//   node studies/snow-trails/live.browser.mjs [--day 4] [--minutes 3] [--out DIR]
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), opt = (n, f) => (args.includes('--' + n) ? args[args.indexOf('--' + n) + 1] : f);
const day = Number(opt('day', 4)), minutes = Number(opt('minutes', 3)), out = opt('out', '');
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-snow'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=${day}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy?.app.current === 'Game' && goldfantasy.app.intro === 'None', undefined, { timeout: 120000 });
  await page.evaluate(async () => {
    goldfantasy.host.stop();
    window.clock = 0;
    window.trails = await import('/packages/native-renderer/src/snow-trails.ts');
    window.hud = await import('/apps/web/src/native/odin-perk-hud.ts');
  });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
  for (let s = 0; s < minutes * 60; s += 2) {
    const key = ['KeyA', 'KeyS', 'KeyD', 'KeyW'][Math.floor(s / 6) % 4];
    if (await page.evaluate(() => hud.perkCardsOpen(goldfantasy.app.gameSession.game))) { await page.keyboard.press('Tab'); await page.keyboard.press('1'); await frames(60); }
    await page.keyboard.down(key);
    await frames(120);
    await page.keyboard.up(key);
    if (s % 20 === 0) console.log(s, JSON.stringify(await page.evaluate(() => { const g = goldfantasy.app.gameSession.game, c = g.town.climate(), r = g.renderer.state ?? g.renderer; return { time: +g.town.time.toFixed(1), snow: +c.snow.toFixed(2), wet: c.wet, prints: trails.printsLying(g.renderer.state ?? g.renderer.s ?? g.renderer), reduced: (g.renderer.state ?? g.renderer.s ?? g.renderer).reducedMotion, zoom: +g.camera.zoom.toFixed(2) }; })));
  }
  if (out) await page.screenshot({ path: `${out}/snow-live.png` });
} finally {
  await browser?.close();
  await server.close();
}
