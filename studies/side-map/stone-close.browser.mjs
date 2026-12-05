// Map 2's stone up close: Odin set by the rock tiles with the most rock round them, at a close zoom, seeds 5, 11, 42.
//   node studies/side-map/stone-close.browser.mjs [--out dir] [--tag name]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, d) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : d; };
const out = resolve(arg('--out', '/tmp/claude-1000/s/555682106192/scratchpad/stone-tiles')), tag = arg('--tag', 'after');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-sidemap'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const seed of [5, 11, 42]) {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.on('pageerror', (e) => console.log(`${seed}: ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}&day=2&map=2`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy?.app?.gameSession?.game, undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 0; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
    await frames(20);
    const spots = await page.evaluate(async () => {
      const area = (await import('/packages/engine/src/play-area.ts')).playArea, odinOf = (await import('/packages/engine/src/odin-identity.ts')).odinOf;
      const g = goldfantasy.app.gameSession.game, t = g.town, m = t.world, a = area(m), rock = (x, y) => m.inside(x, y) && m.at(x, y).terrain === 4;
      let best = [];
      for (let y = a.box.top; y < a.box.bottom; ++y) for (let x = a.box.left; x < a.box.right; ++x) {
        let n = 0; for (let dy = -3; dy <= 3; ++dy) for (let dx = -3; dx <= 3; ++dx) n += rock(x + dx, y + dy);
        if (a.inside[y * a.width + x]) best.push([n, x, y]);
      }
      best.sort((p, q) => q[0] - p[0]);
      const picks = [];
      for (const b of best) if (picks.length < 2 && picks.every((p) => Math.hypot(p[1] - b[1], p[2] - b[2]) > 8)) picks.push(b);
      window.place = (x, y) => { const o = odinOf(t); o.position = t.grid.nearestWalkable({ x: x + 0.5, y: y + 2.5 }); o.path = []; g.camera.zoom = 5; g.zoomGoal = 5; };
      return picks;
    });
    for (const [i, [, x, y]] of spots.entries()) {
      await page.evaluate(([x, y]) => place(x, y), [x, y]);
      await frames(60);
      await page.screenshot({ path: resolve(out, `${tag}-seed${seed}-${i}.png`) });
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
