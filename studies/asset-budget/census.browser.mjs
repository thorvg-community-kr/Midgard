// What the background sends to ThorVG, by kind of thing, and what a frame of it costs. Headless Chromium on the real
// GPU at 1920x1080; the game is driven frame by frame.
//   node studies/asset-budget/census.browser.mjs [--roots BEFORE,AFTER] [--views shore,settlement,forest,mountains,tree,grown]
//       [--zooms 2.46,6,12] [--count] [--time] [--shots DIR] [--json FILE] [--batches 3] [--frames 40]
// `--count` walks the paint tree of each view and counts, for every shape that is shown and on the screen: paths,
// segments and control points (a line's end is one point, a cubic's three), paint nodes, and how many of them had
// their path rebuilt in a frame. Buildings are Lottie animations: their shapes and vertices are read from the JSON.
// `--time` times still and walking frames: the app's update, ThorVG's prepare (`canvas.update`), its draw and the
// GPU. With two roots the batches alternate, so the load of the machine falls on both alike; the best is kept.
// `--shots DIR` writes a screenshot of the world of each view and zoom (density 2, where the interface has its own
// canvas, which is hidden for it).
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const roots = (arg('roots', null) ?? arg('root', '.')).split(',').map((r) => resolve(r));
const sides = roots.length === 2 ? ['before', 'after'] : ['tree'];
const views = arg('views', 'shore,settlement,forest,mountains,tree,grown').split(',');
const zooms = arg('zooms', '2.46,6,12').split(',').map(Number);
const ablate = arg('ablate', null)?.split(',');
const counting = process.argv.includes('--count'),
  timing = process.argv.includes('--time'),
  shots = arg('shots', null);
const batches = Number(arg('batches', 3)),
  perBatch = Number(arg('frames', 40));
const W = 1920,
  H = 1080;

async function install() {
  const [person, catalog, guide, sprouts, treePainter, peaks, bough] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/apps/web/src/native/guide-preferences.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/native-renderer/src/tree-painter.ts'),
    import('/packages/native-renderer/src/mountain-peaks.ts'),
    import('/packages/engine/src/world-tree-bough.ts'),
  ]);
  const depth = await import('/packages/native-renderer/src/world-depth.ts');
  const [identity, seals] = await Promise.all([import('/packages/engine/src/odin-identity.ts'), import('/packages/engine/src/gate-seals.ts')]);
  guide.setGuidePreference('cards', false);
  const S = catalog.Structure;
  const host = goldfantasy.host,
    game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk.find((p) => p.race !== person.Race.TreeBorn);
  const c = (window.census = {
    clock: window.walkClock,
    zoom: 6,
    home: null,
    /** Odin stands at `at` (the nearest walkable tile), the view cut to him. */
    put(at) {
      const t = town(),
        o = odin(),
        p = t.grid.nearestWalkable(at);
      o.position = { ...p };
      o.path = [];
      c.home = { ...p };
    },
    /** The middle of the square of `side` tiles that holds the most of `score`, over the whole map. */
    best(score, side) {
      const map = town().map(),
        w = map.width(),
        h = map.height();
      let top = -1,
        at = null;
      for (let y = 4; y + side < h - 4; y += 3)
        for (let x = 4; x + side < w - 4; x += 3) {
          let n = 0;
          for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) n += score(map, x + i, y + j);
          if (n > top) {
            top = n;
            at = { x: x + side / 2, y: y + side / 2 };
          }
        }
      return at;
    },
    stage(view) {
      const t = town(),
        map = t.map();
      t.summonRaid = () => {};
      if (view === 'shore') c.put(odin().position);
      else if (view === 'settlement') {
        const campAt = t.grid.nearestWalkable(map.camp());
        for (let i = 0; i < 400 && !t.placed.some((b) => b.kind === S.Camp); ++i)
          t.place(S.Camp, { x: campAt.x + Math.cos(i * 2.39996) * i * 0.05, y: campAt.y + Math.sin(i * 2.39996) * i * 0.05 }, 0);
        const kinds = [S.Tent, S.Storehouse, S.Watchtower, S.Cottage, S.WoodStore, S.StoneStore, S.Lumberyard, S.Quarry,
          S.Sawmill, S.Stoneworks, S.Tent, S.Campfire, S.Townhouse, S.Torch, S.Manor, S.Tent];
        let placed = 0;
        for (let i = 0; i < 1500 && placed < 26; ++i) {
          const r = 4 + 12 * Math.sqrt(i / 1500),
            at = { x: campAt.x + Math.cos(i * 2.39996) * r, y: campAt.y + Math.sin(i * 2.39996) * r };
          if (t.place(kinds[i % kinds.length], at, 0)) placed++;
        }
        // All built but three, which stay sites half done.
        t.placed.forEach((b, i) => (b.progress = i % 9 === 4 ? 0.5 : 1));
        ++t.changes;
        c.put({ x: campAt.x + 1, y: campAt.y + 4 });
      } else if (view === 'forest') c.put(c.best((m, x, y) => m.at(x, y).trees, 10));
      else if (view === 'mountains') c.put(c.best((m, x, y) => (peaks.peakAt(m, x, y) ? 1 : 0), 14));
      else if (view === 'grown') {
        // The World Tree and the wreath in full leaf: the first tree child made and every place purified.
        t.told.push(identity.firstSproutDeed);
        map.dungeons().forEach((site, i) => {
          if (seals.sealable(site)) t.depth[i] = seals.sealFloors;
        });
        ++t.changes;
        const foot = bough.worldTreeFoot(map);
        // In front of where it rises and to its left, so the branch is drawn whole, not as the see-through veil.
        c.put({ x: foot.x - 2, y: foot.y + 8 });
      } else if (view === 'tree') {
        const foot = bough.worldTreeFoot(map);
        // In front of where it rises and to its left, so the branch is drawn whole, not as the see-through veil.
        c.put({ x: foot.x - 2, y: foot.y + 8 });
      }
      game().paused = false;
    },
    /** Kinds of thing left out of the picture, to time what the rest costs (`--ablate`). */
    hidden: new Set(),
    kindOfKey(key) {
      const what = key.split(':')[0];
      if (what === 'tree' || (what === 'sprout' && key.split(':').length === 4)) return 'trees';
      if (what === 'building') return 'buildings';
      if (['peak', 'bed', 'outcrop', 'stone'].includes(what) || key === 'landmark:skull') return 'peaks and rocks';
      if (what === 'wreath' || key === 'landmark:world-tree') return 'world tree and wreath';
      if (what === 'dungeon') return 'hostile places';
      return null;
    },
    hide() {
      const r = game().renderer;
      const shown = (on, node) => {
        const alpha = on ? 255 : 0;
        if (node.alpha !== alpha) node.opacity(alpha);
      };
      for (const rows of [r.rowBuildings, r.rowTrees, r.rows])
        for (const row of rows)
          for (const child of row.children) {
            const key = depth.depthKeyOf(child);
            const kind = key && c.kindOfKey(key);
            if (kind && (c.hidden.has(kind) || c.wasHidden?.has(kind))) shown(!c.hidden.has(kind), child);
          }
      for (const [name, layers] of [['ground', [r.ground]], ['ground cover', [r.groundCover, r.ornaments]], ['roads', [r.roads]]])
        if (c.hidden.has(name) || c.wasHidden?.has(name)) for (const l of layers) shown(!c.hidden.has(name), l);
      // Cast shadows: their layer taken out of the world and put back in its place.
      if (r.shadows && (c.hidden.has('shadows') || c.wasHidden?.has('shadows'))) {
        const has = r.world.children.includes(r.shadows);
        if (c.hidden.has('shadows') && has) {
          c.shadowAt = r.world.children.indexOf(r.shadows);
          r.world.children = r.world.children.filter((x) => x !== r.shadows);
        } else if (!c.hidden.has('shadows') && !has) {
          const list = [...r.world.children];
          list.splice(c.shadowAt, 0, r.shadows);
          r.world.children = list;
        }
      }
      c.wasHidden = new Set(c.hidden);
    },
    upkeep() {
      if (c.hidden.size || c.wasHidden?.size) c.hide();
      game().camera.zoom = c.zoom;
      if (game().combatHud) game().combatHud.autoPause = null;
    },
    still() {
      game().paused = true;
    },
    frame() {
      c.upkeep();
      c.parts = {};
      const from = performance.now();
      host.render((c.clock += 1 / 60));
      const drawn = performance.now();
      c.gl?.finish();
      c.parts['gpu wait'] = performance.now() - drawn;
      c.parts.frame = performance.now() - from;
      return c.parts;
    },
    run(n) {
      const out = [];
      for (let i = 0; i < n; ++i) out.push(c.frame());
      return out;
    },
    wrap(target, method, name) {
      const original = target[method];
      target[method] = function (...a) {
        const from = performance.now();
        try {
          return original.apply(this, a);
        } finally {
          c.parts[name] = (c.parts[name] ?? 0) + performance.now() - from;
        }
      };
    },
    instrument() {
      const g = game(),
        r = g.renderer;
      c.wrap(g.town, 'advance', 'tick');
      c.wrap(r, 'update', 'world update');
      c.wrap(r.adapter, 'sync', 'world sync');
      c.wrap(goldfantasy.app, 'render', 'app render');
      c.wrap(host.canvas, 'update', 'tvg update');
      c.wrap(host.canvas, 'render', 'tvg render');
      // The GPU is waited for through the context ThorVG draws with (Emscripten's current GL context).
      const m = globalThis.__ThorVGModule;
      c.gl = typeof m?.ctx?.finish === 'function' ? m.ctx : null;
      c.hasGl = !!c.gl;
    },
    /** Nodes sent to ThorVG a frame, by type and by the layer or kind of thing they are under (`--probe`). */
    probe(n = 30) {
      const r = game().renderer,
        a = r.adapter,
        inner = a.syncNode,
        owner = new Map(),
        counts = {};
      const mark = (node, label) => {
        if (owner.has(node)) return;
        owner.set(node, label);
        if (node.children) for (const child of node.children) mark(child, label);
      };
      a.syncNode = function (node, shade) {
        const k = `${owner.get(node) ?? 'other'} ${node.type}`;
        counts[k] = (counts[k] ?? 0) + 1;
        return inner.call(this, node, shade);
      };
      for (let i = 0; i < n; ++i) {
        owner.clear();
        for (const o of r.objects.children) mark(o, depth.depthKeyOf(o)?.split(':')[0] ?? o.constructor.name);
        for (const [k, v] of Object.entries(r)) if (v && typeof v === 'object' && 'alpha' in v && r.world.children.includes(v)) mark(v, k);
        c.frame();
      }
      a.syncNode = inner;
      for (const k in counts) counts[k] = Math.round((counts[k] / n) * 10) / 10;
      return counts;
    },
    /** Walks right from where he was put: the view moves every frame. */
    walkFrom() {
      const o = odin();
      o.position = { ...c.home };
      o.path = [];
    },
    /** What the background sends, by kind of thing; units, monsters, Odin and the effects are left out. */
    count(frames = 3) {
      const r = game().renderer,
        a = r.adapter,
        t = town(),
        map = t.map();
      const names = new Map();
      for (const [k, v] of Object.entries(r)) if (v && typeof v === 'object' && 'alpha' in v) names.set(v, k);
      const out = {};
      const W = innerWidth, H = innerHeight;
      const shown = (b) => b && !(b.x > W || b.y > H || b.x + b.w < 0 || b.y + b.h < 0);
      const species = Object.fromEntries(Object.entries(sprouts.TreeSpecies).filter(([, v]) => typeof v === 'number').map(([k, v]) => [v, k]));
      const kindOf = (key) => {
        const [what, ...rest] = key.split(':');
        if (what === 'building') {
          const b = t.building(Number(rest[0]));
          return b ? `building ${S[b.kind]}${b.built() ? '' : ' (site)'}` : 'building ?';
        }
        if (what === 'tree') {
          const [x, y, i] = rest.map(Number);
          return `tree ${species[treePainter.treeAt(map, x, y, i).species]}`;
        }
        if (what === 'sprout') return rest.length === 3 ? 'tree (growing)' : null;
        if (what === 'person' || what === 'beast' || what === 'making') return null;
        if (what === 'landmark') return `landmark ${rest[0]}`;
        if (what === 'stone') return 'rock (deposit)';
        if (what === 'peak') return 'mountain peak';
        if (what === 'outcrop' || what === 'bed') return `outcrop ${what}`;
        if (what === 'dungeon') return 'hostile place';
        return what;
      };
      const rebuilt = new Map();
      // Paths rebuilt in a frame: shapes whose path version moves between frames.
      const versions = new Map();
      const each = (node, fn, owner) => {
        if (!node.alpha) return;
        if (node.children) for (const child of node.children) each(child, fn, owner);
        else fn(node, owner);
        if (node.clipper) each(node.clipper, fn, owner);
      };
      const lists = () => {
        const list = [];
        for (const layer of r.world.children) {
          const name = names.get(layer) ?? '?';
          if (name === 'objects') {
            for (const o of layer.children) {
              if (!o.alpha) continue;
              const members = o.members ? o.members.map((m) => m.paint) : [o];
              const key = depth.depthKeyOf(members[0]);
              if (o.members && o.members[0]?.paint && !key) continue;
              let kind = key ? kindOf(key) : o.constructor.name;
              if (kind === null) continue;
              if (o.members && /Sprout/.test(o.constructor.name)) continue;
              list.push([o, kind]);
            }
          } else if (['effects', 'combat', 'combatGround', 'selection', 'overlay', 'prints', 'splashes'].includes(name)) continue;
          else list.push([layer, `layer ${name}`]);
        }
        list.push([r.background, 'layer background'], [r.vignette, 'layer vignette'], [r.overcast, 'layer overcast']);
        return list;
      };
      for (let f = 0; f < frames; ++f) {
        c.frame();
        for (const [node, kind] of lists())
          each(node, (shape) => {
            const v = versions.get(shape);
            const now = shape.pathVersion ?? shape.dataVersion ?? shape.currentFrame;
            if (v !== undefined && v !== now) rebuilt.set(kind, (rebuilt.get(kind) ?? 0) + 1 / (frames - 1));
            versions.set(shape, now);
          });
      }
      for (const [node, kind] of lists()) {
        const e = (out[kind] ??= { things: 0, nodes: 0, paths: 0, segments: 0, points: 0, cubics: 0, lottieShapes: 0 });
        let any = false;
        each(node, (shape) => {
          const b = a.renderedBounds(shape);
          if (b && !shown(b)) return;
          any = true;
          e.nodes++;
          if (shape.type === 'animation') {
            const json = shape.json;
            e.lottieShapes += (json.match(/"ty":"sh"/g) ?? []).length;
            for (const m of json.matchAll(/"v":\[((?:\[[^\]]*\],?)*)\]/g)) {
              const n = (m[1].match(/\[/g) ?? []).length;
              e.paths++;
              e.segments += n;
              e.points += n;
            }
            return;
          }
          for (const cmd of shape.commands ?? []) {
            if (cmd[0] === 'M' || cmd[0] === 'R' || cmd[0] === 'E') e.paths++;
            if (cmd[0] === 'L') (e.segments++, e.points++);
            else if (cmd[0] === 'C') (e.segments++, (e.points += 3), e.cubics++);
            else if (cmd[0] === 'R') ((e.segments += 4), (e.points += 4));
            else if (cmd[0] === 'E') ((e.segments += 4), (e.points += 12), (e.cubics += 4));
          }
          if (shape.rings?.count) {
            e.paths += shape.rings.count;
            e.segments += shape.rings.used / 2;
            e.points += shape.rings.used / 2;
          }
          if (shape.curves?.commands) {
            const cv = shape.curves;
            for (let i = 0; i < cv.commands; i++) {
              const code = cv.codes[i];
              if (code === 0) e.paths++;
              else if (code === 1) (e.segments++, e.points++);
              else if (code === 2) (e.segments++, (e.points += 3), e.cubics++);
            }
          }
        });
        if (any) e.things++;
      }
      for (const [k, v] of rebuilt) if (out[k]) out[k].rebuiltPerFrame = Math.round(v * 10) / 10;
      for (const k of Object.keys(out)) if (!out[k].nodes) delete out[k];
      return out;
    },
  });
}

let browser;
const servers = roots.map((r) =>
  createServer({
    root: r,
    configFile: resolve(r, 'vite.config.ts'),
    cacheDir: resolve(r, '.vite-perf'),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
  }),
);
/** Opens the game; a WebGL context refused or lost while the GPU is busy with other work is asked for again. */
async function open(context, port, view, zoom, tries = 4) {
  for (let i = 1; ; i++)
    try {
      const page = await context.newPage();
      try {
        return await openOnce(page, port, view, zoom);
      } catch (e) {
        await page.close().catch(() => {});
        throw e;
      }
    } catch (e) {
      if (i >= tries) throw e;
      console.log(`retrying (${String(e).split('\n')[0]})`);
      await new Promise((ok) => setTimeout(ok, 3000 * i));
    }
}
async function openOnce(page, port, view, zoom) {
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 240000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.walkClock = 100;
  });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.walkClock += 0.16)); }, n);
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await frames(28);
  await page.mouse.move(-10, -10);
  await page.evaluate(install);
  await page.evaluate(({ view, zoom }) => {
    census.zoom = zoom;
    census.stage(view);
    census.instrument();
  }, { view, zoom });
  // Settle: the view reaches him, rows and pieces in view are built, then the world stands still.
  await page.evaluate(() => census.run(180));
  await page.evaluate(() => {
    census.still();
    census.run(30);
  });
  return page;
}
const results = Object.fromEntries(sides.map((s) => [s, {}]));
try {
  const resolved = await Promise.all(servers);
  for (const s of resolved) {
    const ready = new Promise((ok) => s.httpServer.once('listening', ok));
    s.httpServer.listen(0, '127.0.0.1');
    await ready;
  }
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const view of views)
    for (const zoom of zooms) {
      const label = `${view}@${zoom}`;
      // Counts and pictures one side at a time: two pages at density 2 can run out of WebGL contexts.
      if (counting || shots)
        for (let k = 0; k < sides.length; ++k) {
          // A browser of its own: WebGL contexts of a closed page are not always given back at once.
          const own = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
          const context = await own.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: shots ? 2 : 1 });
          const page = await open(context, resolved[k].httpServer.address().port, view, zoom);
          const r = (results[sides[k]][label] ??= {});
          if (counting) r.count = await page.evaluate(() => census.count(4));
          if (shots) {
            const dir = resolve(shots, sides[k]);
            await mkdir(dir, { recursive: true });
            // The page as the compositor shows it, the interface's own canvas hidden: the world alone.
            await page.evaluate(() => {
              for (const canvas of document.querySelectorAll('canvas')) if (canvas !== goldfantasy.host.element) canvas.style.visibility = 'hidden';
              census.frame();
            });
            await page.screenshot({ path: resolve(dir, `${view}-${zoom}.png`) });
          }
          await own.close();
        }
      // Both sides in one browser of their own, so their batches can be taken in turn.
      const timer = timing ? await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] }) : null;
      const contexts = timing ? await Promise.all(sides.map(() => timer.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }))) : [];
      const pages = [];
      if (timing) for (let k = 0; k < sides.length; ++k) pages.push(await open(contexts[k], resolved[k].httpServer.address().port, view, zoom));
      if (process.argv.includes('--probe'))
        for (let k = 0; k < sides.length; ++k) {
          const own = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
          const page = await open(await own.newContext({ viewport: { width: W, height: H } }), resolved[k].httpServer.address().port, view, zoom);
          console.log(label, sides[k], 'probe still', JSON.stringify(await page.evaluate(() => census.probe(30))));
          await page.evaluate(() => {
            census.walkFrom();
            goldfantasy.app.gameSession.game.paused = false;
          });
          await page.keyboard.down('ArrowRight');
          await page.evaluate(() => census.run(10));
          console.log(label, sides[k], 'probe walk', JSON.stringify(await page.evaluate(() => census.probe(30))));
          await page.keyboard.up('ArrowRight');
          await own.close();
        }
      if (timing)
        for (const mode of ablate ? ['still', 'walk', ...ablate.flatMap((k) => [`still -${k}`, `walk -${k}`])] : ['still', 'walk']) {
          const means = sides.map(() => []);
          for (let b = 0; b < batches; ++b)
            for (let k = 0; k < sides.length; ++k) {
              const page = pages[k];
              await page.evaluate((hide) => (census.hidden = new Set(hide ? [hide] : [])), mode.split(' -')[1] ?? null);
              if (mode.startsWith('still'))
                await page.evaluate(() => {
                  census.walkFrom();
                  census.still();
                  census.run(90);
                });
              if (mode.startsWith('walk')) {
                await page.evaluate(() => {
                  census.walkFrom();
                  goldfantasy.app.gameSession.game.paused = false;
                });
                await page.keyboard.down('ArrowRight');
                await page.evaluate(() => census.run(10));
              }
              const records = await page.evaluate((n) => census.run(n), perBatch);
              if (mode.startsWith('walk')) await page.keyboard.up('ArrowRight');
              const mean = {};
              for (const n of new Set(records.flatMap((x) => Object.keys(x)))) mean[n] = records.reduce((s, x) => s + (x[n] ?? 0), 0) / records.length;
              means[k].push(mean);
            }
          for (let k = 0; k < sides.length; ++k) {
            const best = {};
            for (const n of Object.keys(means[k][0])) best[n] = Math.min(...means[k].map((m) => m[n] ?? 0));
            ((results[sides[k]][label] ??= {}).time ??= {})[mode] = best;
          }
        }
      for (let k = 0; k < sides.length; ++k) console.log(label, sides[k], JSON.stringify(results[sides[k]][label] ?? {}));
      await timer?.close();
    }
  if (arg('json', null)) await writeFile(arg('json'), JSON.stringify(results, null, 1));
} finally {
  await browser?.close();
  for (const s of await Promise.all(servers)) await s.close();
}
