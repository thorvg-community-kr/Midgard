// A quick look at one staged scene in the real app, for studies: node studies/defence/look.mjs <out.png> <scene.js> [width height]
// The scene file is the body of an async function given (page, frames, click, bounds); a new game is already begun.
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
const [out, sceneFile, w = '1440', h = '900'] = process.argv.slice(2);
const scene = await readFile(sceneFile, 'utf8');
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => { if (m.text().startsWith('LOOK')) console.log(m.text().slice(0, 6000)); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${process.env.SEED ?? 5}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0); });
  const frames = (n, step = 0.16) => page.evaluate(({ n, step }) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const s = (window.shotClock += step); if (i >= n - 2) host.render(s); else app.render(host.width, host.height, s); } }, { n, step });
  const bounds = (id, menu = false) => page.evaluate(({ id, menu }) => { const app = goldfantasy.app; return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds; }, { id, menu });
  const click = async (id, menu = false) => { const r = await bounds(id, menu); if (!r) return false; await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); await frames(2); return true; };
  await frames(4); await click('new-game', true); await frames(8); await page.keyboard.press('Escape'); await frames(30);
  for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
  await page.mouse.move(+w - 60, +h - 40);
  const run = new Function('page', 'frames', 'click', 'bounds', `return (async () => { ${scene} })()`);
  await run(page, frames, click, bounds);
  await page.screenshot({ path: out });
  console.log('wrote', out);
} finally { await browser?.close(); await server.close(); }
