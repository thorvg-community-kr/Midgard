// Draws the title with only its region built and with the whole map built, at the same moment, and compares the
// pictures (compare.py in the same folder counts the differing pixels). Run from the repository root:
//   node studies/title-still/compare-region.mjs OUT_DIR && python3 studies/title-still/compare.py OUT_DIR
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.argv[2] ?? 'artifacts/refactor/opus-title/region-compare');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const report = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [width, height, dpr] of [[1920, 1080, 1], [1200, 760, 1], [390, 844, 1]])
    for (const whole of [false, true]) {
      const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr })).newPage();
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
      // A fresh title in each page, the same frames at the same times; one builds its region, the other the map.
      await page.evaluate((whole) => {
        const app = goldfantasy.app, host = goldfantasy.host;
        host.stop();
        if (whole) Object.getPrototypeOf(app.preview).buildOnly = function () {};
        app.preparePreview();
        app.stage();
        window.t = 1000;
      }, whole);
      for (const at of [20, 70]) {
        await page.evaluate((at) => {
          const app = goldfantasy.app, host = goldfantasy.host;
          while (app.titlePlay.elapsed < at) host.render((window.t += 1 / 60));
        }, at);
        await page.screenshot({ path: resolve(out, `${width}x${height}-${at}-${whole ? 'whole' : 'region'}.png`) });
        report.push({ width, height, at, whole });
      }
      await page.context().close();
    }
  await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
