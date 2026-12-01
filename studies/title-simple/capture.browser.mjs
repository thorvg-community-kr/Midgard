// Captures the title at a desktop window, an upright phone and a tablet, in English and Korean, fresh and with a game
// to continue and a best run kept, and lists the title's controls. Run from the repository root:
//   node studies/title-simple/capture.browser.mjs OUT_DIR
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.argv[2] ?? 'artifacts/refactor/opus-title2/capture');
const sizes = [['desk', 1440, 900, false], ['phone', 390, 844, true], ['tablet', 1024, 768, true], ['sideways', 568, 320, true]];
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const report = {};
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [size, width, height, touch] of sizes) {
    if (only && !only.includes(size)) continue;
    for (const lang of ['ENG', 'KR']) {
      for (const state of ['fresh', 'kept']) {
        const name = `${size}-${lang}-${state}`;
        const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
        await context.addInitScript(([lang, state]) => {
          localStorage.setItem('midgard.locale', lang);
          if (state === 'kept') localStorage.setItem('midgard.best', JSON.stringify({ held: 1503, felled: 9120 }));
        }, [lang, state]);
        const page = await context.newPage(), errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
        await page.evaluate(() => {
          goldfantasy.host.stop();
          window.clock = Math.max(0, goldfantasy.app.lastFrame || 0) + 1;
          window.frames = (n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); };
        });
        // The Korean font loads on its own time.
        await page.waitForTimeout(lang === 'KR' ? 1500 : 200);
        if (state === 'kept') {
          await page.evaluate(() => {
            goldfantasy.app.command('scene.new');
            window.frames(20);
            goldfantasy.app.command('scene.skip-saga');
            window.frames(90);
            goldfantasy.app.command('scene.title');
          });
        }
        // Into the opening breeze, the scene settled.
        await page.evaluate(() => window.frames(240));
        await page.screenshot({ path: resolve(out, `${name}.png`) });
        // SETTINGS=1: also the title's Settings, where loading and the tools now stand.
        if (process.env.SETTINGS && lang === 'ENG' && state === 'kept') {
          await page.evaluate(() => { goldfantasy.app.openSettings(); window.frames(10); });
          await page.screenshot({ path: resolve(out, `${size}-settings.png`) });
          await page.evaluate(() => { goldfantasy.app.closeSettings(); window.frames(2); });
        }
        report[name] = await page.evaluate(() => ({
          scene: goldfantasy.app.current,
          view: goldfantasy.app.preview?.view(),
          controls: goldfantasy.app.overlay.controls.filter((c) => c.bounds.w > 0).map((c) => ({ id: c.id, enabled: c.enabled, ...c.bounds })),
        }));
        report[name].errors = errors;
        await context.close();
      }
    }
  }
  await mkdir(out, { recursive: true });
  await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 1));
  console.log(Object.entries(report).map(([k, v]) => `${k}: ${v.scene} ${v.controls.map((c) => c.id + (c.enabled ? '' : '(off)')).join(' ')} ${v.errors.join(';')}`).join('\n'));
} finally {
  await browser?.close();
  await server.close();
}
