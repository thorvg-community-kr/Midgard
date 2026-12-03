// Odin in danger in the real app (`odin-danger.ts`): the screen at full health, at 30% and at 12%, and a strip of the
// bands' pulse over one beat at 12%, in the first night and in the first day's battle, on a desk window and a phone
// held upright.
//   node studies/odin-danger/capture.browser.mjs [--out dir]
// Pictures are <device>-<name>.png in --out (default artifacts/refactor/odin-danger).
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/odin-danger');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const devices = {
    desk: { viewport: { width: 1440, height: 900 }, touch: false },
    phone: { viewport: { width: 390, height: 844 }, touch: true },
  };
  for (const [device, { viewport, touch }] of Object.entries(devices)) {
    const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch }),
      page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
    await page.evaluate(() => {
      if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
      goldfantasy.host.stop();
      window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
    });
    const frames = (n, step = 1 / 60, health = -1) =>
      page.evaluate(({ n, step, health }) => {
        const { host, app } = goldfantasy;
        for (let i = 0; i < n; i++) {
          const seconds = (window.shotClock += step);
          if (health >= 0 && window.game) window.game.town.folk[0].health = health;
          if (i >= n - 2) host.render(seconds);
          else app.render(host.width, host.height, seconds);
        }
      }, { n, step, health });
    const bounds = (id, menu = false) =>
      page.evaluate(({ id, menu }) => {
        const app = goldfantasy.app;
        return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
      }, { id, menu });
    const press = async (r) => {
      if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
      else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    };
    const shot = (name) => page.screenshot({ path: resolve(out, `${device}-${name}.png`) });
    await frames(4, 0.16);
    await press(await bounds('new-game', true));
    await frames(8, 0.16);
    await page.keyboard.press('Escape');
    await frames(30, 0.16);
    if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
    await page.evaluate(() => {
      window.game = goldfantasy.app.gameSession.game;
      goldfantasy.app.gameSession.services.frameTime = () => window.shotClock;
    });
    for (let i = 0; i < 600 && !(await bounds('perk-cards/card-0')); ++i) await frames(1, 0.05);
    if (await bounds('perk-cards/card-0')) {
      await press(await bounds('perk-cards/card-0'));
      await frames(60);
    }
    // A building set chosen puts its tool in hand: put it down.
    if (!touch) await page.mouse.click(viewport.width / 2, viewport.height / 2, { button: 'right' });
    else if (await bounds('placement-cancel')) await press(await bounds('placement-cancel'));
    await page.keyboard.press('Escape');
    // At night (the first night), then in the first day's battle.
    for (const when of ['night', 'day']) {
      if (when === 'day') await frames(3000, 1 / 30, 1);
      await frames(30, 1 / 30, 1);
      await shot(`${when}-full`);
      await frames(60, 1 / 30, 0.3);
      await shot(`${when}-30`);
      await frames(60, 1 / 30, 0.12);
      // One beat at 12%: twelve pictures 1/20 s apart, a beat and a little more.
      for (let i = 0; i < 12; i++) {
        await frames(3, 1 / 60, 0.12);
        await shot(`${when}-pulse-${i}`);
      }
      await frames(30, 1 / 30, 0.12);
      await shot(`${when}-12`);
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
console.log('pictures in', out);
