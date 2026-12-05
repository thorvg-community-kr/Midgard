// Map 2 since 2026-12-05 in the real app: the World Tree spreading left seen from the valley's right end, the top of
// the valley (the range, its stone and the woods' edge), and the whole valley at the widest view from the start; by
// day and at night, desktop and phone, and the frame's cost at the right end.
//   node studies/side-map/tree-left.browser.mjs [--out dir] [--seeds 5,11,42] [--map 2]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; };
const out = resolve(arg('--out', '/tmp/claude-1000/s/555682106192/scratchpad/tree-left')),
  seeds = arg('--seeds', '5,11,42').split(',').map(Number), map = Number(arg('--map', '2')), only = arg('--views', 'desk,phone').split(',');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-sidemap'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const errors = [], notes = [], shots = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const views = {
    desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  };
  for (const seed of seeds) for (const viewName of only) {
    const page = await (await browser.newContext(views[viewName])).newPage(), tag = `map${map}-${seed}-${viewName}`;
    page.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}&day=2&map=${map}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 0; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
    const click = async (id) => {
      const r = await page.evaluate((id) => goldfantasy.app.overlay?.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
      if (!r) return false;
      await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
      return true;
    };
    await frames(4);
    for (let i = 0; i < 60 && !(await click('new-game')); i++) await frames(10);
    for (let i = 0; i < 160 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) {
      await page.keyboard.press('Escape');
      await frames(10);
    }
    await page.evaluate(async () => {
      window.mod = { rounds: await import('/packages/engine/src/raid-rounds.ts'), odin: await import('/packages/engine/src/odin-identity.ts'), state: await import('/apps/web/src/native/game-app-state.ts'), perks: await import('/packages/engine/src/odin-perks.ts'), area: await import('/packages/engine/src/play-area.ts'), geo: await import('/packages/engine/src/geometry.ts'), types: await import('/packages/engine/src/world-types.ts') };
      window.game = () => goldfantasy.app.gameSession.game;
      window.settle = () => { const t = game().town; for (let n = 0; n < 40; ++n) { const offer = mod.perks.perkOffer(t); if (!offer?.cards?.length || !mod.perks.choosePerk(t, offer.cards[0].id)) break; } };
      window.zoom = (z) => { const g = game(); g.camera.zoom = z; g.zoomGoal = z; };
      window.widest = () => mod.state.widestZoom(game());
      // Odin to the walkable ground of the play area farthest one way on the screen (`key` scores a screen point).
      window.place = (key) => {
        const t = game().town, o = mod.odin.odinOf(t), a = mod.area.playArea(t.world);
        let best = null, score = -Infinity;
        for (let cell = 0; cell < a.inside.length; ++cell) {
          const x = cell % a.width, y = Math.floor(cell / a.width);
          if (!a.inside[cell] || mod.types.isWater(t.world.at(x, y).terrain)) continue;
          const p = mod.geo.project(x + 0.5, y + 0.5), s = key(p, x, y);
          if (s > score) { score = s; best = { x: x + 0.5, y: y + 0.5 }; }
        }
        o.position = t.grid.nearestWalkable(best);
        o.path = [];
        return best;
      };
      window.calm = () => { const t = game().town; for (const m of t.beasts) if (m.raider) m.health = 0; const o = mod.odin.odinOf(t); if (o) o.health = 1; };
    });
    const shoot = async (name, label) => {
      await page.evaluate(() => { settle(); calm(); });
      await frames(50);
      const file = `${tag}-${name}.png`;
      await page.screenshot({ path: resolve(out, file) });
      shots.push({ file, label: `${label} (map ${map}, seed ${seed}, ${viewName})` });
    };
    const widest = await page.evaluate(() => widest());
    const closer = widest * 1.12;
    // The whole valley from the start at the widest view.
    await page.evaluate((z) => { zoom(z); const t = game().town; place((p, x, y) => -Math.hypot(x + 0.5 - t.world.camp().x, y + 0.5 - t.world.camp().y)); }, widest);
    await shoot('start', 'From the start, widest view');
    // The right end: the shore by the World Tree.
    await page.evaluate((z) => { zoom(z); const a = mod.area.playArea(game().town.world), s = mod.geo.project(a.shore.x, a.shore.y); place((p) => -Math.hypot(p.x - s.x, p.y - s.y)); }, widest);
    await shoot('right', 'Right end by the World Tree, widest view (day)');
    await page.evaluate((z) => zoom(z), closer);
    await shoot('right-closer', 'Right end, one notch closer');
    if (viewName === 'desk') {
      const cost = await page.evaluate((z) => {
        zoom(z);
        const times = [];
        for (let i = 0; i < 300; i++) { const t0 = performance.now(); goldfantasy.host.render((window.clock += 1 / 60)); times.push(performance.now() - t0); }
        times.sort((a, b) => a - b);
        return { median: times[150].toFixed(1), p95: times[285].toFixed(1) };
      }, widest);
      notes.push(`${tag} right end host.render over 300 frames: median ${cost.median} ms, p95 ${cost.p95} ms`);
      // The top of the valley: the range, its stone and the woods.
      await page.evaluate((z) => { zoom(z); place((p) => -p.y); }, widest);
      await shoot('top', 'Top of the valley, widest view');
      await page.evaluate((z) => { zoom(z); place((p) => -p.y - Math.abs(p.x - mod.geo.project(game().town.world.camp().x, game().town.world.camp().y).x) * 0.5 - p.x * 0.6); }, widest);
      await shoot('top-left', 'Upper left of the valley, widest view');
    }
    // At night, back at the right end.
    await page.evaluate(() => {
      const t = game().town;
      for (let k = 0; k < 30000; ++k) {
        const r = mod.rounds.roundOutlook(t);
        if (r && r.phase === 'night' && r.wait < 60) break;
        calm();
        t.advance(1 / 60);
        settle();
      }
    });
    await page.evaluate((z) => { zoom(z); const a = mod.area.playArea(game().town.world), s = mod.geo.project(a.shore.x, a.shore.y); place((p) => -Math.hypot(p.x - s.x, p.y - s.y)); }, widest);
    await frames(60);
    await shoot('right-night', 'Right end at night, widest view');
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, `shots-map${map}.json`), JSON.stringify(shots));
console.log(notes.join('\n'));
console.log(`${errors.length} errors`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
