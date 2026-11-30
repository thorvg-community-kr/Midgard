// Frames of the level moment round Odin (the ring at his feet, the leaves), at zoom 2.46 and 6, as strips.
//   node studies/level-ring/capture.browser.mjs --label before|after
import { mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const label = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : 'after',
  out = resolve('artifacts/refactor/opus-levelring', label),
  W = 960,
  H = 600;
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-levelring'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const zoom of [2.46, 6]) {
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }),
      page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => {
      if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
      goldfantasy.host.stop();
      window.clock = 100;
    });
    const frames = (n, step = 1 / 60) => page.evaluate(([n, step]) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += step)); }, [n, step]);
    await frames(4, 0.16);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8, 0.16);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await page.evaluate(async () => (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false));
    await frames(60);
    for (let i = 0; i < 8; i++) {
      const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
      if (!ok) break;
      await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
      await frames(2);
    }
    await page.mouse.move(W - 4, H - 4);
    await page.evaluate((zoom) => {
      const g = goldfantasy.app.gameSession.game;
      g.camera.zoom = g.zoomGoal = zoom;
    }, zoom);
    await frames(90);
    // A level gained: the moment begins on the next frame.
    await page.evaluate(() => {
      const o = goldfantasy.app.gameSession.game.town.folk[0];
      o.level = Math.max(2, o.level + 1);
    });
    const dir = resolve(out, `zoom-${String(zoom).replace('.', '')}`);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    for (let k = 0; k < 12; k++) {
      await frames(4);
      await page.screenshot({ path: `${dir}/${String(k).padStart(3, '0')}.png`, clip: { x: W / 2 - 240, y: Math.min(H - 300, H / 2 + 32 * zoom - 200), width: 480, height: 300 } });
    }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${dir}/%03d.png`, '-vf', 'tile=6x2', '-frames:v', '1', `${dir}-strip.png`]);
    await context.close();
    console.log(label, zoom, 'done');
  }
} finally {
  await browser?.close();
  await server.close();
}
