// Opens the game headless and lists the skald drum clips fetched and any console error: a clip missing from the
// manifest would leave its cue silent.   node studies/skald-sound/load.browser.mjs
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ logLevel: 'error', cacheDir: '.vite-skald', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }),
    fetched = [], errors = [];
  page.on('response', (r) => { if (r.url().includes('/audio/sfx/skald/')) fetched.push(`${r.status()} ${r.url().replace(/.*\/audio\//, '')}`); });
  page.on('console', (m) => { if (m.type() === 'error' || /missing|sample/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=2`, { waitUntil: 'domcontentloaded' });
  await page.mouse.click(640, 400);
  await page.waitForTimeout(25000);
  console.log(JSON.stringify({ fetched, errors }, null, 1));
} finally {
  await browser.close();
  await server.close();
}
