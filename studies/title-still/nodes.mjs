// Counts what the title's world scene holds: paint nodes in all, those shown (no hidden ancestor), by top layer.
// Run from the repository root: node studies/title-still/nodes.mjs [width height]
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const [width, height] = [Number(process.argv[2] ?? 1200), Number(process.argv[3] ?? 760)];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })).newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
  const result = await page.evaluate(() => {
    goldfantasy.host.stop();
    for (let i = 0; i < 30; i++) goldfantasy.host.render(100 + i / 60);
    const r = goldfantasy.app.preview.renderer,
      count = (node, shown) => {
        const visible = shown && node.alpha !== 0;
        let all = 1, seen = visible ? 1 : 0;
        for (const child of node.children ?? []) {
          const c = count(child, visible);
          all += c.all;
          seen += c.seen;
        }
        return { all, seen };
      };
    const layers = {};
    for (const [key, value] of Object.entries(r)) if (value && typeof value === 'object' && 'children' in value && 'alpha' in value) layers[key] = count(value, true);
    const big = Object.entries(layers).sort((a, b) => b[1].all - a[1].all).slice(0, 14);
    return { root: count(r.root, true), rows: r.rows.length, layers: Object.fromEntries(big) };
  });
  console.log(JSON.stringify(result, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
