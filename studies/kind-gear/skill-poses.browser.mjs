// Captures `skill-poses.html` (each skill's authored clip on the real figure) and the clips played before.
//   node studies/kind-gear/skill-poses.browser.mjs [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : 'artifacts/refactor/opus-kindgear/skills-v2');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1050, height: 1200 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  for (const flat of [0, 1]) {
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/studies/kind-gear/skill-poses.html?flat=${flat}`);
    await page.waitForFunction(() => window.posesDrawn, undefined, { timeout: 120000 });
    await page.waitForTimeout(300);
    await (await page.$('canvas')).screenshot({ path: resolve(out, flat ? 'poses-before.png' : 'poses-after.png') });
  }
} finally {
  await browser?.close();
  await server.close();
}
