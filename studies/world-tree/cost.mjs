// What the World Tree and its wreath cost a frame, in the real game: frame time at a view with the tree, a view
// with a piece of the wreath, and a view far from both, with the wreath and with it switched off; the fills a
// built piece holds; and the cost of the cull pass alone. node studies/world-tree/cost.mjs [SEED]
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const root = resolve(import.meta.dirname, '../..');
const seed = Number(process.argv[2] ?? 5);
const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 120000 });
  await page.evaluate(async () => {
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    goldfantasy.host.stop();
    window.clock = Math.max(0, goldfantasy.app.lastFrame || 0);
    window.frames = (n, dt = 0.16) => {
      for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += dt));
    };
    frames(4);
  });
  const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
  await page.evaluate(() => frames(8));
  await page.keyboard.press('Escape');
  const result = await page.evaluate(async () => {
    for (let i = 0; i < 600; i++) {
      frames(1);
      const app = goldfantasy.app;
      if (app.current === 'Game' && app.intro === 'None' && !app.arrival) break;
    }
    const g = goldfantasy.app.gameSession.game,
      town = g.town,
      renderer = g.renderer,
      { project } = await import('/packages/engine/src/geometry.ts'),
      { cullWreath } = await import('/packages/native-renderer/src/world-wreath.ts'),
      { worldTreeFoot } = await import('/packages/engine/src/world-tree-bough.ts'),
      { Rect } = await import('/packages/native-ui/src/types.ts');
    g.paused = true;
    const art = renderer.wreath,
      pieces = art.pieces,
      foot = worldTreeFoot(town.map()),
      piece = pieces.find((p) => town.grid.walkable(town.grid.nearestWalkable(p.at))),
      // Far from the tree and from every piece: the walkable tile farthest from both.
      far = (() => {
        let best = null, score = -1;
        for (let y = 0; y < town.map().height(); y += 2)
          for (let x = 0; x < town.map().width(); x += 2) {
            const p = { x: x + 0.5, y: y + 0.5 };
            if (!town.grid.walkable(p)) continue;
            const d = Math.min(Math.hypot(p.x - foot.x, p.y - foot.y), ...pieces.map((q) => Math.hypot(q.at.x - p.x, q.at.y - p.y)));
            if (d > score) { score = d; best = p; }
          }
        return best;
      })();
    const place = (at, zoom) => {
      const odin = town.folk[0], p = town.grid.nearestWalkable(at);
      odin.position.x = p.x; odin.position.y = p.y;
      g.camera.zoom = zoom;
      const s = project(p.x, p.y);
      g.camera.x = s.x; g.camera.y = s.y - 32;
      frames(20, 0.05);
    };
    const time = (n = 90) => {
      const t0 = performance.now();
      frames(n, 0.05);
      return +((performance.now() - t0) / n).toFixed(2);
    };
    const shown = () => art.holders.filter((h) => h.alpha === 255),
      fills = (node) => (node.children ? node.children.reduce((n, c) => n + fills(c), 0) : 1);
    const out = { pieces: pieces.length, views: {} };
    for (const [name, at] of [['tree', foot], ['piece', piece.at], ['far', far]])
      for (const zoom of [2.455, 6]) {
        place(at, zoom);
        const on = time();
        const inView = shown();
        out.views[`${name}@${zoom}`] = { ms: on, piecesShown: inView.length, fills: inView.reduce((n, h) => n + fills(h), 0),
          built: art.worn.filter((g) => g !== null).length };
      }
    // The same views with the wreath switched off, for comparison.
    renderer.wreath = null;
    art.holders.forEach((h) => h.opacity(0));
    for (const [name, at] of [['tree', foot], ['piece', piece.at], ['far', far]]) {
      place(at, 2.455);
      out.views[`${name}@2.455`].msOff = time();
    }
    // The cull pass alone, alternating two views so it never takes its early return.
    const a = new Rect(0, 0, 500, 320), b = new Rect(10, 10, 500, 320), t0 = performance.now();
    for (let i = 0; i < 2000; i++) cullWreath(art, town, i % 2 ? a : b, 0);
    out.cullMicroseconds = +(((performance.now() - t0) / 2000) * 1000).toFixed(1);
    return out;
  });
  console.log(JSON.stringify(result, null, 1));
} finally {
  await browser?.close().catch(() => {});
  await server.close().catch(() => {});
}
