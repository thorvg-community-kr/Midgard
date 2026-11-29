// Captures the title's still scene, frame by frame, on a desktop window and a touch screen, and measures what moves.
// Run from the repository root: node studies/title-still/capture.mjs OUT_DIR
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.argv[2] ?? 'artifacts/refactor/opus-title/capture');
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const report = {};
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [name, viewport, touch] of [['desk', { width: 1200, height: 760 }, false], ['touch', { width: 390, height: 844 }, true]]) {
    const dir = resolve(out, name);
    await mkdir(dir, { recursive: true });
    const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
    await page.evaluate(() => {
      goldfantasy.host.stop();
      window.clock = Math.max(0, goldfantasy.app.lastFrame || 0);
      window.frames = (n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); };
      window.frames(120);
    });
    const state = () => page.evaluate(() => {
      const t = goldfantasy.app.preview.state();
      return { clock: t.clock(), folk: JSON.stringify(t.folk.map((p) => p.position)), view: JSON.stringify(goldfantasy.app.preview.camera ?? null) };
    });
    const first = await state();
    // Three moments of the title's weather: the opening breeze, the gusts under cloud, the shower.
    let frame = 0;
    for (const [label, at] of [['breeze', 10], ['gusts', 38], ['shower', 64]]) {
      await page.evaluate((at) => { while (goldfantasy.app.titlePlay.elapsed < at) window.frames(30); }, at);
      for (let i = 0; i < 30; i++) {
        await page.evaluate(() => window.frames(3));
        await page.screenshot({ path: resolve(dir, `f${String(frame++).padStart(3, '0')}.png`) });
      }
      report[`${name}-${label}`] = await page.evaluate(() => {
        // The cost of a frame in this weather: the median and the slowest of 120 renders, in ms.
        const times = [];
        for (let i = 0; i < 120; i++) {
          const at = performance.now();
          window.frames(1);
          times.push(performance.now() - at);
        }
        times.sort((a, b) => a - b);
        const c = goldfantasy.app.preview.state().climate();
        return { weather: c.weather, rain: c.intensity, wind: c.wind, median: times[60], p95: times[114], worst: times[119] };
      });
    }
    const last = await state();
    report[name] = { clockStood: first.clock === last.clock, peopleStood: first.folk === last.folk, viewStood: first.view === last.view, errors };
    await context.close();
  }
  await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report));
} finally {
  await browser?.close();
  await server.close();
}
