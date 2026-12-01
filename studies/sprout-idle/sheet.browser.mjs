// A sheet of the idle clips' poses: node studies/sprout-idle/sheet.browser.mjs
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve('artifacts/refactor/exp-rounds2/idle');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-sprout-idle'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 2400, height: 2050 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log(m.text()));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/studies/sprout-idle/sheet.html`);
  await page.waitForFunction(() => window.drawn, undefined, { timeout: 120000 });
  await page.screenshot({ path: resolve(out, 'poses.png') });
} finally {
  await browser?.close();
  await server.close();
}
