// Captures what stands and its shadows in the real game: a forest's edge, a mountain range, the great branch over
// the water, the coast's wreath and a settlement, at zoom 2.46 and 6, at several hours, and the title.
//   node studies/shadows/capture.mjs ROOT OUT [VIEWS]
// ROOT is the source tree to serve (its own Vite server on port 0), OUT where the pictures go. VIEWS=forest,branch
// keeps only the views whose names begin with one of these. Headless Chromium on the real GPU, audio muted.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const root = resolve(process.argv[2] ?? '.');
const out = resolve(process.argv[3] ?? 'artifacts/refactor/opus-shadows/after');
const only = (process.argv[4] ?? process.env.VIEWS)?.split(',');
const wanted = (name) => !only || only.some((prefix) => name.startsWith(prefix));
const lapse = process.env.LAPSE === '1';
await mkdir(out, { recursive: true });
const server = await createServer({ root, configFile: resolve(root, 'vite.config.ts'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const report = {};
try {
  await listenLocal(server);
  const url = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('crash', () => console.log('PAGE CRASHED'));
  page.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 200)));
  if (wanted('title')) {
    await page.goto(`${url}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
    await page.evaluate(() => {
      goldfantasy.host.stop();
      window.clock = Math.max(0, goldfantasy.app.lastFrame || 0);
      for (let i = 0; i < 240; i++) goldfantasy.host.render((window.clock += 1 / 60));
    });
    await page.screenshot({ path: resolve(out, 'title.png') });
    report.title = await page.evaluate(() => {
      const times = [];
      for (let i = 0; i < 150; i++) {
        const at = performance.now();
        goldfantasy.host.render((window.clock += 1 / 60));
        times.push(performance.now() - at);
      }
      times.sort((a, b) => a - b);
      return { median: +times[75].toFixed(2), p95: +times[142].toFixed(2) };
    });
  }
  await page.goto(`${url}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
  await page.evaluate(async () => {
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
  await page.evaluate(() => {
    for (let i = 0; i < 600; i++) {
      frames(1);
      const app = goldfantasy.app;
      if (app.current === 'Game' && app.intro === 'None' && !app.arrival) break;
    }
    frames(10);
  });
  const spots = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game,
      town = g.town,
      map = town.map(),
      { project } = await import('/packages/engine/src/geometry.ts'),
      { Structure } = await import('/packages/engine/src/building-catalog.ts'),
      { worldTreeFoot } = await import('/packages/engine/src/world-tree-bough.ts'),
      { wreathPieces } = await import('/packages/native-renderer/src/world-wreath.ts'),
      odin = town.folk[0],
      start = { x: odin.position.x, y: odin.position.y },
      w = map.width(),
      h = map.height(),
      count = (cx, cy, r, test) => {
        let n = 0;
        for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (x >= 0 && y >= 0 && x < w && y < h && test(map.at(x, y))) n++;
        return n;
      };
    let forest = null, fs = -1, ridge = null, rs = -1;
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        const d = Math.hypot(x - start.x, y - start.y);
        if (d > 45 || !town.grid.walkable({ x: x + 0.5, y: y + 0.5 }) || map.at(x, y).trees) continue;
        const trees = count(x + 2, y - 2, 3, (t) => t.trees > 0), peaks = count(x, y - 4, 5, (t) => t.terrain === 7), open = count(x - 2, y + 2, 2, (t) => !t.trees);
        const f = trees * 2 + Math.min(peaks, 12) + open - d * 0.2;
        if (f > fs) { fs = f; forest = { x: x + 0.5, y: y + 0.5 }; }
        const m = peaks * 2 + count(x, y - 6, 4, (t) => t.terrain === 7) - d * 0.3;
        if (m > rs) { rs = m; ridge = { x: x + 0.5, y: y + 0.5 }; }
      }
    const foot = worldTreeFoot(map);
    let beach = null, bd = 1e9;
    for (let y = Math.floor(foot.y) - 20; y < foot.y + 20; y++)
      for (let x = Math.floor(foot.x) - 20; x < foot.x + 20; x++) {
        const p = { x: x + 0.5, y: y + 0.5 };
        if (!town.grid.walkable(p)) continue;
        const e = Math.hypot(x - foot.x, y - foot.y);
        if (e < bd) { bd = e; beach = p; }
      }
    // The view of the branch is centred between where it rises and over its arc.
    const branch = { x: foot.x + 4, y: foot.y + 1, free: true };
    const pieces = wreathPieces(map).map((p) => ({ p, d: Math.hypot(p.at.x - start.x, p.at.y - start.y) })).sort((a, b) => a.d - b.d);
    const wreath = pieces[0] && { x: pieces[0].p.at.x, y: pieces[0].p.at.y, free: true };
    // A settlement by the start: the camp, homes, yards, a store, a watchtower, a torch and a campfire.
    const placed = [];
    const put = (kind, dx, dy, from = start) => {
      const at = { x: from.x + dx, y: from.y + dy },
        spot = kind === Structure.Campfire ? { center: at, angle: 0 } : town.fit(kind, at, 0);
      if (!spot || town.place(kind, spot.center, spot.angle) === false) return null;
      placed.push(kind);
      return town.buildings().at(-1);
    };
    const camp = put(Structure.Camp, 0, -3);
    town.completeConstruction();
    // A road from the camp down and along, finished, with torches along it (a torch needs a finished road).
    const { sharpAnchor } = await import('/packages/engine/src/road-network.ts');
    const bend = { x: start.x, y: start.y + 2.4 };
    if (camp) town.buildRoad([sharpAnchor({ x: camp.center.x, y: camp.center.y + 0.8 }), sharpAnchor(bend)]);
    town.buildRoad([sharpAnchor({ x: start.x - 5, y: start.y + 2.4 }), sharpAnchor(bend)]);
    town.buildRoad([sharpAnchor(bend), sharpAnchor({ x: start.x + 5, y: start.y + 2.4 })]);
    town.completeConstruction();
    for (const dx of [-4.2, -1.6, 1.4, 4]) {
      const spot = town.fit(Structure.Torch, { x: start.x + dx, y: start.y + 2.9 }, 0);
      if (town.place(Structure.Torch, spot.center, spot.angle)) placed.push(Structure.Torch);
    }
    const tent = put(Structure.Tent, -3.5, 0.5);
    const second = put(Structure.Tent, 3.5, 0);
    const store = put(Structure.Storehouse, 4, -4.5);
    put(Structure.Lumberyard, -4.5, -4.5);
    put(Structure.Watchtower, 1.5, 4.5);
    // A campfire among the tents and the trees by the forest's edge, and fires beside the other tent and the store.
    if (tent) put(Structure.Campfire, 1.3, 0.2, tent.center);
    if (second) put(Structure.Campfire, -0.4, 1.4, second.center);
    if (store) put(Structure.Campfire, -0.6, 2.2, store.center);
    town.completeConstruction();
    g.paused = true;
    window.place = (p, zoom, hour) => {
      const odin = town.folk[0],
        // Over the water the view is set free of the land: Odin stands where the view is, paused.
        stand = p.free ? p : (town.grid.nearestWalkable(p) ?? p);
      // The view follows Odin: he stands where the view is to be.
      odin.position.x = stand.x;
      odin.position.y = stand.y;
      odin.path = [];
      g.camera.zoom = zoom;
      const s = project(stand.x, stand.y);
      g.camera.x = s.x;
      g.camera.y = s.y - 32;
      if (hour !== undefined) town.editHour(hour);
      g.paused = true;
      frames(12, 0.05);
    };
    // Odin stays home: the views are the land's.
    odin.path = [];
    const fire = town.buildings().find((b) => b.kind === Structure.Campfire),
      torch = town.buildings().filter((b) => b.kind === Structure.Torch)[1];
    return { start, forest, ridge, beach, branch, wreath, placed: placed.length,
      fire: fire && { x: fire.center.x, y: fire.center.y - 0.6, free: true }, torch: torch && { x: torch.center.x, y: torch.center.y - 0.6, free: true }, torches: town.buildings().filter((b) => b.kind === Structure.Torch).length };
  });
  report.spots = spots;
  console.log(JSON.stringify(spots));
  const hours = { morning: 7.5, noon: 12, evening: 17, dusk: 19, night: 1 };
  const views = [
    ['forest', spots.forest, [2.455, 6]],
    ['ridge', spots.ridge, [2.455, 6]],
    ['branch', spots.branch, [2.455]],
    ['wreath', spots.wreath, [2.455, 6]],
    ['settlement', { x: spots.start.x, y: spots.start.y - 1 }, [2.455, 6]],
    ['campfire', spots.fire, [2.455, 6]],
    ['torches', spots.torch, [2.455, 6]],
  ];
  for (const [name, at, zooms] of views) {
    if (!at) continue;
    for (const zoom of zooms)
      for (const [label, hour] of Object.entries(hours)) {
        // At zoom 6 only noon and evening, and the settlement's night.
        if (zoom > 3 && label !== 'noon' && label !== 'evening' && !(['settlement', 'campfire', 'torches'].includes(name) && (label === 'night' || label === 'dusk'))) continue;
        const file = `${name}-z${zoom}-${label}`;
        if (!wanted(file)) continue;
        await page.evaluate(([at, zoom, hour]) => place(at, zoom, hour), [at, zoom, hour]);
        await page.screenshot({ path: resolve(out, `${file}.png`) });
      }
  }
  // The cost of a frame over the forest and the ridge at zoom 2.46 at noon: the median and the slowest of 150 renders,
  // each to the end of the GPU's work.
  if (wanted('cost')) {
    for (const [name, at, hour] of [['forest', spots.forest, 12], ['forest-evening', spots.forest, 17], ['ridge', spots.ridge, 12], ['settlement', spots.start, 12], ['settlement-night', spots.start, 1]]) {
      report[`cost-${name}`] = await page.evaluate(([at, hour]) => {
        place(at, 2.455, hour);
        const canvas = document.querySelector('canvas'),
          gl = canvas.getContext('webgl2') || canvas.getContext('webgl'),
          pixel = new Uint8Array(4),
          g = goldfantasy.app.gameSession.game,
          batch = () => {
            const times = [];
            for (let i = 0; i < 150; i++) {
              // The camera drifts a little, so the culling and depth order run as in play.
              g.camera.x += i % 2 ? 0.7 : -0.7;
              const t = performance.now();
              goldfantasy.host.render((window.clock += 1 / 60));
              gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
              times.push(performance.now() - t);
            }
            times.sort((a, b) => a - b);
            return [times[75], times[142]];
          };
        batch();
        const runs = [batch(), batch(), batch()].sort((a, b) => a[0] - b[0]);
        const r = goldfantasy.app.gameSession.game.renderer,
          count = (node, shown) => {
            const visible = shown && node.alpha !== 0;
            let seen = visible ? 1 : 0;
            for (const child of node.children ?? []) seen += count(child, visible);
            return seen;
          };
        return { median: +runs[0][0].toFixed(2), p95: +runs[0][1].toFixed(2), nodes: count(r.root, true), shadowNodes: r.shadows ? count(r.shadows, true) : 0 };
      }, [at, hour]);
    }
  }
  // What laying the shadows costs a frame while the day's light moves: the forest's edge from 6 to 18 o'clock in
  // small steps, the time between the 'animation' and 'shadows' marks of each frame.
  if (wanted('cost')) {
    report['cost-sweep'] = await page.evaluate(async ([at]) => {
      const { worldPhases } = await import('/packages/native-renderer/src/world-phases.ts');
      place(at, 2.455, 6);
      let from = 0;
      const spent = [];
      worldPhases.mark = (step) => {
        if (step === 'animation') from = performance.now();
        if (step === 'shadows') spent.push(performance.now() - from);
      };
      const town = goldfantasy.app.gameSession.game.town;
      for (let h = 6; h <= 18; h += 0.02) {
        town.editHour(h);
        goldfantasy.host.render((window.clock += 1 / 60));
      }
      worldPhases.mark = undefined;
      spent.sort((a, b) => a - b);
      return spent.length ? { frames: spent.length, median: +spent[spent.length >> 1].toFixed(3), p95: +spent[Math.floor(spent.length * 0.95)].toFixed(3), worst: +spent.at(-1).toFixed(3) } : null;
    }, [spots.forest]);
  }
  // What the fires' own light and shadows cost: at the campfire among the tents and at the torches, at night and at
  // dusk, zoom 2.46 and 6, standing and walking, with the fires' shadow layer and the sun's gate taken out and put back
  // in turn in one page (best of 4 batches of 60 frames each way, each frame to the end of the GPU's work).
  if (wanted('cost-fire')) {
    for (const [name, at] of [['campfire', spots.fire], ['torches', spots.torch]])
      for (const zoom of [2.455, 6])
        for (const [label, hour] of [['night', 1], ['dusk', 19]])
          report[`cost-fire-${name}-z${zoom}-${label}`] = await page.evaluate(([at, zoom, hour]) => {
            place(at, zoom, hour);
            const g = goldfantasy.app.gameSession.game,
              r = g.renderer,
              canvas = document.querySelector('canvas'),
              gl = canvas.getContext('webgl2') || canvas.getContext('webgl'),
              pixel = new Uint8Array(4),
              world = r.world;
            let saved = null;
            const hide = (off) => {
              if (off && !saved) {
                saved = [...world.children];
                const gate = world.children.find((c) => c !== r.shadows && c.children?.[0] === r.shadows && c.masking);
                world.children = world.children.filter((c) => c !== r.fireShadows).map((c) => (c === gate ? r.shadows : c));
              } else if (!off && saved) {
                world.children = saved;
                saved = null;
              }
            };
            const batch = (off, walk) => {
              hide(off);
              const times = [];
              for (let i = 0; i < 60; i++) {
                if (walk) g.camera.x += i % 2 ? 1.5 : -1.5;
                const t = performance.now();
                goldfantasy.host.render((window.clock += 1 / 60));
                gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
                times.push(performance.now() - t);
              }
              hide(false);
              times.sort((a, b) => a - b);
              return times[30];
            };
            const out = {};
            for (const walk of [false, true]) {
              const on = [], off = [];
              batch(false, walk);
              for (let k = 0; k < 4; k++) {
                on.push(batch(false, walk));
                off.push(batch(true, walk));
              }
              out[walk ? 'walk' : 'still'] = { with: +Math.min(...on).toFixed(2), without: +Math.min(...off).toFixed(2) };
            }
            return out;
          }, [at, zoom, hour]);
  }
  // A day in a strip of frames: the forest's edge and the branch, every half hour from 5 to 21.
  if (lapse) {
    for (const [name, at] of [['forest', spots.forest], ['branch', spots.branch]]) {
      const dir = resolve(out, `lapse-${name}`);
      await mkdir(dir, { recursive: true });
      let i = 0;
      for (let hour = 5; hour <= 21; hour += 0.25) {
        await page.evaluate(([at, hour]) => place(at, 2.455, hour), [at, hour]);
        await page.screenshot({ path: resolve(dir, `f${String(i++).padStart(3, '0')}.png`), clip: { x: 360, y: 190, width: 1200, height: 700 } });
      }
    }
  }
  report.errors = errors;
  await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report));
} finally {
  await browser?.close();
  await server.close();
}
