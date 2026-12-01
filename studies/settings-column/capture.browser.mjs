// The settings window without debug mode on a phone held upright (390x844), English and Korean, on the title and in a
// game (the user, 2026-12-02: "The mobile settings window is far too cluttered right now."). Writes PNGs to
// artifacts/refactor/settings-column/.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve('artifacts/refactor/settings-column');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [width, height, touch] of [[390, 844, true], [1280, 800, false]])
    for (const locale of ['EN', 'KR']) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
      await context.addInitScript((locale) => {
        localStorage.setItem('midgard.locale', locale);
        localStorage.setItem('midgard.debug', 'false');
      }, locale);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(async (locale) => {
        (await import('/packages/localization/src/index.ts')).storeLocale(locale);
        (await import('/apps/web/src/native/debug-mode.ts')).setDebugMode(false);
        goldfantasy.host.stop();
        window.clock = goldfantasy.app.lastFrame || 0;
      }, locale);
      const frames = (n) => page.evaluate((n) => {
        for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 0.1));
      }, n);
      const open = async (name) => {
        await page.evaluate((touch) => {
          const app = goldfantasy.app;
          app.touchInput = touch;
          app.settingsOpen = true;
          app.settingsPage = 'Main';
        }, touch);
        await frames(6);
        await page.screenshot({ path: `${out}/${width}x${height}-${locale.toLowerCase()}-${name}.png` });
        await page.evaluate(() => (goldfantasy.app.settingsOpen = false));
      };
      await frames(10);
      await open('title');
      await page.evaluate(() => {
        const app = goldfantasy.app;
        app.newGame = true;
        app.requested = 'Game';
      });
      await frames(20);
      await page.keyboard.press('Escape');
      for (let i = 0; i < 60 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) await frames(5);
      await frames(10);
      await open('game');
      if (errors.length) console.log(width, locale, errors.join('\n'));
      await context.close();
    }
  console.log('done');
} finally {
  await browser?.close();
  await server.close();
}
