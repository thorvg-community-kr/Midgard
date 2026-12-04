// The offer of the Æsir with empty stores: shoots it, presses every card, then Later, and says whether play goes on.
//   node studies/freeze/poor-aesir.browser.mjs [--phone] [--out DIR]
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), phone = args.includes('--phone'), out = args.includes('--out') ? args[args.indexOf('--out') + 1] : '.', name = phone ? 'phone' : 'desk';
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-freeze'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 } : { viewport: { width: 1440, height: 900 } })).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy?.app.current === 'Game' && goldfantasy.app.intro === 'None', undefined, { timeout: 120000 });
  await page.evaluate(async () => {
    const pouch = await import('/packages/engine/src/odin-pouch.ts'), { Product } = await import('/packages/engine/src/building-catalog.ts');
    window.hud = await import('/apps/web/src/native/odin-perk-hud.ts');
    const town = goldfantasy.app.gameSession.game.town;
    pouch.fromPool(town, Product.Wood, 1e9);
    pouch.fromPool(town, Product.Stone, 1e9);
  });
  const state = () => page.evaluate(() => { const g = goldfantasy.app.gameSession.game; return { time: +g.town.time.toFixed(2), cards: hud.perkCardsOpen(g), speed: g.gameSpeed(), stock: g.town.stock(), controls: g.context.controls.filter((c) => c.id.startsWith('perk-cards/')).map((c) => [c.id, c.enabled, Math.round(c.bounds.x), Math.round(c.bounds.y), Math.round(c.bounds.w), Math.round(c.bounds.h)]) }; });
  const press = async (id) => {
    const r = await page.evaluate((id) => goldfantasy.app.gameSession.game.context.controls.find((c) => c.id === id)?.bounds, id);
    if (!r) return console.log('no control', id);
    if (phone) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2); else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await page.waitForTimeout(1200);
  };
  await page.waitForTimeout(3500);
  console.log('offer', JSON.stringify(await state()));
  await page.screenshot({ path: `${out}/poor-aesir-${name}.png` });
  for (const i of [0, 1, 2]) await press('perk-cards/card-' + i);
  if (!phone) for (const k of ['1', '2', '3', 'Escape']) { await page.keyboard.press(k); await page.waitForTimeout(400); }
  console.log('after cards', JSON.stringify(await state()));
  await press('perk-cards/later');
  await page.waitForTimeout(2500);
  const a = await state();
  await page.waitForTimeout(2000);
  const b = await state();
  console.log('after Later', JSON.stringify(a), b.time > a.time ? 'PLAY GOES ON' : 'STILL STANDS');
  await page.screenshot({ path: `${out}/poor-aesir-${name}-after.png` });
  console.log(errors.length ? errors.join('\n') : 'no errors');
} finally {
  await browser?.close();
  await server.close();
}
