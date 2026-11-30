// The Settings window's Experiments tab, on a desktop and a phone, in a game.
//   node studies/merge/settings.browser.mjs [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve('artifacts/refactor/exp-merge/look');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const phone of [false, true]) {
    const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, deviceScaleFactor: 1 }),
      page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 30)); }, n);
    const tap = async (id) => {
      const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
      if (!r) throw Error('no ' + id);
      if (phone) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
      else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
      await frames(4);
    };
    await frames(4);
    await tap('new-game');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await frames(20);
    const ids = await page.evaluate(() => goldfantasy.app.overlay.controls.filter((c) => c.enabled).map((c) => c.id));
    await tap(ids.find((id) => /settings/.test(id)) ?? 'settings');
    await tap('settings/section/Experiments');
    await tap('settings/experiments/mashing/1');
    await page.screenshot({ path: resolve(out, `${phone ? 'phone' : 'desk'}-settings-experiments.png`) });
    console.log(phone ? 'phone' : 'desk', await page.evaluate(() => localStorage.getItem('midgard.experiments')));
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
