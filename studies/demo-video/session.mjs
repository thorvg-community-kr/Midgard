import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { resolve, join } from 'node:path';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { writeFile } from 'node:fs/promises';

export const scratch = '/tmp/claude-1000/demo-video';
export const viewport = { width: 1920, height: 1080 };

/** One disposable browser profile and one OS-assigned loopback port per take. */
export const captureEpoch = 1024;
export async function openGame(seed, fromDay, work, usePage, clockBase = captureEpoch) {
  const server = await createServer({
    root: resolve(import.meta.dirname, '../..'),
    cacheDir: resolve(work, '.vite-demo'),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  let browser, port;
  try {
    await listenLocal(server);
    port = server.httpServer.address().port;
    await writeFile(join(work, 'session.json'), JSON.stringify({ port, closed: false }));
    browser = await chromium.launch({
      headless: true,
      args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
    });
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'en-US' });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error('Browser error', e.message));
    await page.goto(
      `http://127.0.0.1:${port}/?test&renderer=gl&map=2&seed=${seed}${fromDay > 1 ? '&day=' + fromDay : ''}`,
      { waitUntil: 'domcontentloaded' },
    );
    // The real first gesture also unlocks audio, before the opening saga is skipped.
    await page.mouse.click(64, 64);
    await page.waitForFunction(
      () => window.goldfantasy || document.querySelector('#startup-error'),
      undefined,
      { timeout: 300000 },
    );
    const startup = await page.locator('#startup-error').allTextContents();
    if (startup.length) throw Error(startup.join(' '));
    await page.evaluate((base) => {
      const { host, app } = window.goldfantasy;
      host.stop();
      // An identical epoch keeps floating-point tick boundaries independent of browser startup time.
      window.demoNow = base ?? Math.max(performance.now() / 1000, host.renderedAt);
      if (base != null) {
        const make = app.services.createApplication.bind(app.services);
        app.services.createApplication = (...args) => {
          const child = make(...args);
          if (child.services?.frameTime) child.services.frameTime = () => window.demoNow;
          return child;
        };
      }
    }, clockBase);
    for (let i = 0; i < 200; i++) {
      const state = await page.evaluate((i) => {
        const { host, app } = window.goldfantasy;
        window.demoNow += 1 / 30;
        if (i % 12 === 0) host.render(window.demoNow);
        else app.render(host.width, host.height, window.demoNow);
        const button = app.overlay.controls.find((c) => c.id === 'new-game' && c.enabled);
        return {
          ready: app.current === 'Game' && app.intro === 'None' && !!app.gameSession?.game,
          saga: app.intro !== 'None',
          button: button?.bounds,
        };
      }, i);
      if (state.ready) break;
      if (state.button)
        await page.mouse.click(state.button.x + state.button.w / 2, state.button.y + state.button.h / 2);
      else if (state.saga) await page.keyboard.press('Escape');
      if (i === 199) throw Error('New Game did not open the playing shore');
    }
    await page.evaluate(() => {
      const { host, app } = window.goldfantasy;
      // Notices, first-life moments and card deals read a separate interface clock.
      app.gameSession.services.frameTime = () => window.demoNow;
      host.render((window.demoNow += 1 / 30));
    });
    if (await page.locator('#startup-audio-hint').isVisible()) {
      await page.mouse.click(30, 90);
      await page.locator('#startup-audio-hint').waitFor({ state: 'hidden' });
    }
    return await usePage(page);
  } finally {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
    if (port) await writeFile(join(work, 'session.json'), JSON.stringify({ port, closed: true }));
  }
}
