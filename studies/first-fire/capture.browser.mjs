// A new game's given campfire beside Odin, and a tent's window with its Upgrade button, in the real game.
//   node studies/first-fire/capture.browser.mjs [label] [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  label = args[0] ?? 'now',
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/odin-skills2/first-fire');
await mkdir(out, { recursive: true });
const viewport = { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 }),
    page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 30)); }, n);
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
  await frames(20);
  await page.screenshot({ path: resolve(out, `${label}-start.png`) });
  const info = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town, odin = t.folk[0];
    const [{ Building }, { Structure, Product }, pouch, win] = await Promise.all([
      import('/packages/engine/src/town-models.ts'), import('/packages/engine/src/building-catalog.ts'),
      import('/packages/engine/src/odin-pouch.ts'), import('/apps/web/src/native/building-window.ts')]);
    const fire = t.placed.find((b) => b.kind === Structure.Campfire);
    const tent = new Building(t.nextId++, Structure.Tent, t.grid.nearestWalkable({ x: odin.position.x - 2, y: odin.position.y + 1 }), 0, 0);
    tent.progress = 1; t.placed.push(tent); ++t.changes;
    pouch.intoPool(t, Product.Wood, 20); pouch.intoPool(t, Product.Stone, 8);
    win.openBuildingWindow(goldfantasy.app.gameSession.game, tent.id);
    window.tentId = tent.id;
    return { fire: fire && { x: fire.center.x, y: fire.center.y, built: fire.built() }, odin: odin.position, told: t.told };
  });
  console.log(JSON.stringify(info));
  await frames(30);
  await page.screenshot({ path: resolve(out, `${label}-tent-window.png`) });
  await page.evaluate(async () => {
    const t = goldfantasy.app.gameSession.game.town, up = await import('/packages/engine/src/home-upgrade.ts');
    up.upgradeHome(t, window.tentId);
  });
  await frames(30);
  await page.screenshot({ path: resolve(out, `${label}-cottage-window.png`) });
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
