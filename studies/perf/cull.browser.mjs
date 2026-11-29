// What a late-game frame costs, and how much of it is spent on what the camera does not show. Headless Chromium on
// the real GPU at 1400x900; the game is driven frame by frame (one engine tick a frame).
//   node studies/perf/cull.browser.mjs [--root DIR] [--zooms min,6,12] [--modes still,walk] [--far 1|0]
//       [--shots DIR] [--json FILE] [--batches 3] [--frames 60]
// The scene: a settlement of some thirty buildings round the seat, 160 tree children (a quarter follow Odin, the
// rest at work), 40 monsters fighting the band a few strides from Odin and 160 more spread over the whole map.
// Pictures (`--shots`, `--film`) are taken at a density of 2, where the interface has its own canvas, so the world
// canvas holds the world alone (the interface runs on the wall clock).
// `--far 0` leaves out the 160 far monsters: the difference is what monsters off the screen cost.
// `--root` measures another copy of the tree, so a snapshot from before a change can be run alternately.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const root = resolve(arg('root', '.'));
const zooms = arg('zooms', 'min,6,12').split(',');
const modes = arg('modes', 'still,walk').split(',');
const far = arg('far', '1') !== '0';
const batches = Number(arg('batches', 3)),
  perBatch = Number(arg('frames', 60));
const shots = arg('shots', null);
const W = 1400,
  H = 900;

let browser;

async function install(far) {
  const [person, monsters, ranks, events, sprouts, stock, band, guide, catalog, state] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/town-monsters.ts'),
    import('/packages/engine/src/monster-ranks.ts'),
    import('/packages/engine/src/combat-events.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/sprout-gear.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/apps/web/src/native/guide-preferences.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/apps/web/src/native/game-app-state.ts'),
  ]);
  guide.setGuidePreference('cards', false);
  const depth = await import('/packages/native-renderer/src/world-depth.ts');
  const phases = (await import('/packages/native-renderer/src/world-phases.ts').catch(() => null))?.worldPhases;
  const R = events.MonsterRank,
    S = catalog.Structure;
  const host = goldfantasy.host,
    game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk.find((p) => p.race !== person.Race.TreeBorn);
  // A fixed sequence of numbers: the scene is the same in every copy of the tree.
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  const spiral = (c, i, n, r0, r1) => {
    const r = r0 + (r1 - r0) * Math.sqrt((i + 0.5) / n);
    return town().grid.nearestWalkable({ x: c.x + Math.cos(i * 2.39996) * r, y: c.y + Math.sin(i * 2.39996) * r });
  };
  const p = (window.perf = {
    phases,
    keep: [],
    clock: window.walkClock,
    minZoom: state.GameAppState.minZoom,
    stage() {
      const t = town(),
        o = odin();
      t.summonRaid = () => {};
      t.told.push('packs', 'gate', 'thought', 'monster', 'raid', 'wave');
      o.level = 7;
      const campAt = t.grid.nearestWalkable(t.world.camp());
      const why = [];
      for (let i = 0; i < 400 && !t.placed.some((b) => b.kind === S.Camp); ++i) {
        const at = { x: campAt.x + Math.cos(i * 2.39996) * i * 0.05, y: campAt.y + Math.sin(i * 2.39996) * i * 0.05 };
        const c = t.canPlace(S.Camp, at, 0);
        if (i < 3) why.push(c.reason ?? c.message ?? JSON.stringify(c));
        t.place(S.Camp, at, 0);
      }
      // About thirty buildings round the seat, wherever the ground lets them stand.
      const kinds = [S.Tent, S.Workbench, S.Weaponsmith, S.Storehouse, S.Watchtower, S.Tent, S.WoodStore, S.StoneStore,
        S.Lumberyard, S.Quarry, S.Sawmill, S.Stoneworks, S.Tent, S.Campfire, S.Armorer, S.Tent];
      let placed = 0;
      for (let i = 0; i < 1500 && placed < 30; ++i) {
        const r = 5 + 16 * Math.sqrt(i / 1500),
          at = { x: campAt.x + Math.cos(i * 2.39996) * r, y: campAt.y + Math.sin(i * 2.39996) * r };
        if (t.place(kinds[i % kinds.length], at, 0)) placed++;
        else if (i < 16) why.push(t.canPlace(kinds[i % kinds.length], at, 0).reason);
      }
      console.log('placed', placed, t.placed.length, why.join(' | '));
      for (const b of t.placed) b.progress = 1;
      ++t.changes;
      o.position = t.grid.nearestWalkable({ x: campAt.x + 2, y: campAt.y + 6 });
      o.path = [];
      for (let i = 0; i < 160; ++i)
        sprouts.makeSprout(t, i % 4, spiral(campAt, i, 160, 2, 18));
      stock.dealGear(t.folk.filter((u) => u.race === person.Race.TreeBorn), Object.fromEntries([['sword', 40], ['iron-mace', 20], ['longbow', 24], ['flint-spear', 20], ['wooden-sword', 20], ['shield', 40], ['iron-shield', 40], ['helmet', 40], ['mail-armor', 40], ['stone-axe', 60], ['stone-pick', 40]]));
      band.setShare(t, 0.25);
      p.keep = [];
      for (const u of t.folk) p.keep.push([u, u.health]);
      // Forty fighting a few strides from Odin.
      const gate = t.world.dungeons().findIndex((d) => d.kind !== undefined),
        kind = t.world.dungeons()[gate].kind;
      const near = { x: o.position.x + 4, y: o.position.y + 1 };
      const add = (i, at, raid) => {
        const m = new person.Monster(t.nextMonster++, gate, { ...at });
        m.home = { ...at };
        ranks.rankMonster(m, i % 13 === 0 ? R.Brute : i % 4 === 0 ? R.Grunt : R.Swarmer);
        m.health = monsters.breedOf(kind).health * 400;
        m.vigor = m.health;
        if (raid) {
          m.raider = true;
          m.angry = true;
        }
        t.beasts.push(m);
        p.keep.push([m, m.health]);
      };
      for (let i = 0; i < 40; ++i) add(i, spiral(near, i, 40, 0.5, 3), true);
      // A hundred and sixty roaming the rest of the map, never near the seat.
      if (far) {
        const w = t.world.width(),
          h = t.world.height();
        for (let i = 0, made = 0; made < 160 && i < 5000; ++i) {
          const at = t.grid.nearestWalkable({ x: 4 + rnd() * (w - 8), y: 4 + rnd() * (h - 8) });
          if (Math.hypot(at.x - o.position.x, at.y - o.position.y) < 30) continue;
          add(made++, at, false);
        }
      }
      ++t.changes;
      game().paused = false;
      return { placed, buildings: t.placed.length, why };
    },
    upkeep() {
      for (const [u, health] of p.keep)
        if (u.health < health) {
          u.health = health;
          if (u.downedAt !== undefined) u.downedAt = -1;
        }
      if (p.zoom) game().camera.zoom = p.zoom;
      if (game().paused) {
        game().paused = false;
        if (game().combatHud) game().combatHud.autoPause = null;
      }
    },
    wrap(target, method, name) {
      const original = target[method];
      let depth = 0;
      target[method] = function (...a) {
        if (depth++)
          try {
            return original.apply(this, a);
          } finally {
            --depth;
          }
        const from = performance.now();
        try {
          return original.apply(this, a);
        } finally {
          --depth;
          p.parts[name] = (p.parts[name] ?? 0) + performance.now() - from;
          if (name === 'collect') p.parts['collects (count)'] = (p.parts['collects (count)'] ?? 0) + 1;
        }
      };
    },
    instrument() {
      const g = game(),
        r = g.renderer;
      p.wrap(g.town, 'advance', 'tick');
      p.wrap(r, 'update', 'world update');
      const update = r.update;
      r.update = function (...a) {
        p.phaseAt = performance.now();
        return update.apply(this, a);
      };
      if (p.phases)
        p.phases.mark = (step) => {
          const now = performance.now();
          p.parts[`  ${step}`] = (p.parts[`  ${step}`] ?? 0) + now - p.phaseAt;
          p.phaseAt = now;
        };
      p.wrap(r.adapter, 'sync', 'world sync');
      p.wrap(r.adapter, 'collect', 'collect');
      p.wrap(goldfantasy.app, 'render', 'app render');
      p.wrap(goldfantasy.app, 'presented', 'picking');
      p.wrap(host.canvas, 'update', 'tvg update');
      p.wrap(host.canvas, 'render', 'tvg render');
      p.gl = document.querySelector('canvas').getContext('webgl2');
    },
    frame() {
      p.upkeep();
      p.parts = {};
      const from = performance.now();
      host.render((p.clock += 1 / 60));
      const drawn = performance.now();
      p.gl?.finish();
      const done = performance.now();
      p.parts['gpu wait'] = done - drawn;
      p.parts.frame = done - from;
      return p.parts;
    },
    run(n) {
      const out = [];
      for (let i = 0; i < n; ++i) out.push(p.frame());
      return out;
    },
    /** What ThorVG holds: native paints, nodes attached this frame, and those whose drawn box is off the canvas. */
    census() {
      const W = innerWidth, H = innerHeight;
      const r = game().renderer,
        adapter = r.adapter,
        out = { retained: adapter.retainedPaintCount, shown: 0, shownLeaves: 0, offLeaves: 0, objects: r.objects.children.length, offObjects: 0 };
      const off = (node) => {
        const b = adapter.renderedBounds(node);
        return b && (b.x > W || b.y > H || b.x + b.w < 0 || b.y + b.h < 0);
      };
      for (const o of r.objects.children) if (o.alpha && off(o)) out.offObjects++;
      const walk = (node) => {
        if (!node.alpha) return;
        out.shown++;
        if (node.children) node.children.forEach(walk);
        else {
          out.shownLeaves++;
          if (off(node)) out.offLeaves++;
        }
      };
      walk(r.root);
      // By layer of the world: shown leaves and those drawn wholly off the canvas.
      const names = new Map();
      for (const [k, v] of Object.entries(r)) if (v && typeof v === 'object' && 'alpha' in v && r.world.children.includes(v)) names.set(v, k);
      out.layers = {};
      for (const layer of r.world.children) {
        let n = 0, o = 0;
        const go = (node) => {
          if (!node.alpha) return;
          if (node.children) node.children.forEach(go);
          else {
            n++;
            if (off(node)) o++;
          }
        };
        go(layer);
        if (n) out.layers[names.get(layer) ?? '?'] = `${n}/${o}`;
      }
      const kindOf = new Map();
      for (const [, v] of r.beasts) kindOf.set(v.paint, 'monster');
      for (const [, v] of r.figures) kindOf.set(v.paint, 'figure');
      for (const [, v] of r.sprouts) kindOf.set(v.paint, 'sprout');
      for (const [, v] of r.visuals) kindOf.set(v.picture, 'building');
      out.objectKinds = {};
      for (const o of r.objects.children) {
        if (!o.alpha) continue;
        let k = kindOf.get(o) ?? (o.members ? o.constructor.name : (depth.depthKeyOf?.(o)?.replace(/[:\d]+$/, '').replace(/:[\d:]+$/, '') ?? o.constructor.name));
        if (!kindOf.has(o) && o.children) for (const c of o.children) if (kindOf.has(c)) k = 'wrapped ' + kindOf.get(c);
        let n = 0, f = 0;
        const go = (node) => {
          if (!node.alpha) return;
          if (node.children) node.children.forEach(go);
          else { n++; if (off(node)) f++; }
        };
        go(o);
        const e = (out.objectKinds[k] ??= [0, 0, 0, 0]);
        e[0]++; if (off(o)) e[1]++; e[2] += n; e[3] += f;
      }
      const v = r.view, hw = W / v.zoom / 2, hh = H / v.zoom / 2;
      const project = (q) => ({ x: (q.x - q.y) * 32, y: (q.x + q.y) * 16 });
      const onScreen = (q) => {
        const s = project(q);
        return Math.abs(s.x - v.x) < hw && s.y - v.y < hh + 20 && v.y - s.y < hh + 60;
      };
      let monstersOff = 0, monstersOffShown = 0, sproutsOff = 0, sproutsOffShown = 0;
      for (const m of town().beasts) {
        if (m.insideLair || m.health <= 0) continue;
        const sprite = r.beasts.get(m.id);
        if (!onScreen(m.position)) {
          monstersOff++;
          if (sprite?.paint.alpha) monstersOffShown++;
        }
      }
      for (const u of town().folk) {
        const sprite = r.sprouts.get(u.id);
        if (!sprite || onScreen(u.position)) continue;
        sproutsOff++;
        if (sprite.paint.alpha) sproutsOffShown++;
      }
      Object.assign(out, { monstersOff, monstersOffShown, sproutsOff, sproutsOffShown });
      return out;
    },
    /** Sums of the world canvas's pixels over blocks of 20 by 20, read right after a frame: a cheap picture to compare. */
    blocks() {
      const gl = p.gl,
        w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight,
        buf = (p.buf ??= new Uint8Array(w * h * 4)),
        side = 20,
        cols = Math.ceil(w / side),
        out = new Array(cols * Math.ceil(h / side)).fill(0);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          out[Math.floor(y / side) * cols + Math.floor(x / side)] += buf[i] + buf[i + 1] + buf[i + 2];
        }
      return out;
    },
    /** Frames with the picture of each: a walk to look for anything popping in at the edges. */
    filmed(n) {
      const out = [];
      for (let i = 0; i < n; ++i) {
        p.frame();
        out.push(p.blocks());
      }
      return out;
    },
    /** Nodes the adapter sends in a frame (its `syncNode`), by the world layer and kind of object they are under. */
    probe(n) {
      const r = game().renderer, a = r.adapter, inner = a.syncNode;
      if (!inner) return null;
      const owner = new Map();
      const mark = (node, label) => {
        if (owner.has(node)) return;
        owner.set(node, label);
        if (node.children) for (const c of node.children) mark(c, label);
      };
      const counts = {};
      a.syncNode = function (node, shade) {
        const k = owner.get(node) ?? 'other';
        counts[k] = (counts[k] ?? 0) + 1;
        return inner.call(this, node, shade);
      };
      for (let i = 0; i < n; ++i) {
        owner.clear();
        for (const [, v] of r.beasts) mark(v.paint, 'monster');
        for (const [, v] of r.sprouts) mark(v.paint, 'sprout');
        for (const [, v] of r.figures) mark(v.paint, 'figure');
        for (const o of r.objects.children) mark(o, o.members ? 'batch' : 'other object');
        for (const [k, v] of Object.entries(r)) if (v && typeof v === 'object' && 'alpha' in v && r.world.children.includes(v)) mark(v, k);
        p.frame();
      }
      a.syncNode = inner;
      for (const k in counts) counts[k] = Math.round(counts[k] / n);
      return counts;
    },
    /** The world canvas's pixels as a base64 string of RGBA rows, read right after a frame. */
    pixels() {
      // The back buffer is readable only in the task that drew it: one more frame, read at once.
      p.frame();
      const gl = p.gl,
        w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight,
        buf = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { w, h, data: btoa(s) };
    },
  });
}

// With `--roots BEFORE,AFTER` both copies run side by side, one page each, their batches taken in turn so that the
// load of the machine falls on both alike; the best batch of each is kept.
const roots = arg('roots', null)?.split(',').map((r) => resolve(r)) ?? [root];
const sides = roots.length === 2 ? ['before', 'after'] : [root.split('/').pop()];
const servers = roots.map((r) =>
  createServer({
        root: r,
        configFile: resolve(r, 'vite.config.ts'),
        cacheDir: resolve(r, '.vite-perf'),
        logLevel: 'error',
        server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
      }),
);
const results = Object.fromEntries(sides.map((side) => [side, {}]));
async function open(context, port, zoomName) {
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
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
  await page.mouse.move(W / 2, H / 2);
  await page.evaluate(install, far);
  await page.evaluate((zoomName) => {
    perf.zoom = zoomName === 'min' ? perf.minZoom : Number(zoomName);
    perf.stage();
    perf.instrument();
  }, zoomName);
  // Settle: the band meets the monsters, paints are made.
  await page.evaluate(() => perf.run(120));
  return page;
}
try {
  const resolved = await Promise.all(servers);
  for (const s of resolved) await s.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const zoomName of zooms)
    for (const mode of modes) {
      const label = `${zoomName}/${mode}`;
      // One context a side: each page keeps its own keyboard, so both walk at once.
      const contexts = await Promise.all(sides.map(() => browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: shots || arg('film', null) ? 2 : 1 })));
      const pages = [];
      for (let k = 0; k < sides.length; ++k) pages.push(await open(contexts[k], resolved[k].httpServer.address().port, zoomName));
      if (mode === 'walk') for (const page of pages) await page.keyboard.down('ArrowRight');
      if (arg('film', null)) {
        // No timing: every frame's picture as block sums, for comparing two trees frame by frame.
        for (let k = 0; k < sides.length; ++k) {
          const film = [];
          for (let f = 0; f < batches * perBatch; f += 20) film.push(...(await pages[k].evaluate((n) => perf.filmed(n), 20)));
          const dir = resolve(arg('film'), sides[k]);
          await mkdir(dir, { recursive: true });
          await writeFile(resolve(dir, `${zoomName}-${mode}.json`), JSON.stringify(film));
          console.log(`filmed ${film.length} frames of ${label} (${sides[k]})`);
        }
        for (const c of contexts) await c.close();
        continue;
      }
      if (process.argv.includes('--probe')) {
        for (let k = 0; k < sides.length; ++k) console.log(label, sides[k], JSON.stringify(await pages[k].evaluate(() => perf.probe(30))));
        for (const c of contexts) await c.close();
        continue;
      }
      let cdp;
      if (arg('profile', null)) {
        cdp = await contexts.at(-1).newCDPSession(pages.at(-1));
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
        await cdp.send('Profiler.start');
      }
      const means = sides.map(() => []),
        census = [];
      for (let b = 0; b < batches; ++b)
        for (let k = 0; k < sides.length; ++k) {
          const page = pages[k],
            records = await page.evaluate((n) => perf.run(n), perBatch),
            names = [...new Set(records.flatMap((r) => Object.keys(r)))],
            mean = {};
          for (const n of names) mean[n] = records.reduce((sum, r) => sum + (r[n] ?? 0), 0) / records.length;
          means[k].push(mean);
          if (b === 0) census[k] = await page.evaluate(() => perf.census());
          if (shots) {
            const dir = resolve(shots, sides[k]);
            await mkdir(dir, { recursive: true });
            const px = await page.evaluate(() => perf.pixels());
            await writeFile(resolve(dir, `${zoomName}-${mode}-${b}.rgba`), Buffer.from(px.data, 'base64'));
            await page.screenshot({ path: resolve(dir, `${zoomName}-${mode}-${b}.png`) });
          }
        }
      if (cdp) {
        const { profile } = await cdp.send('Profiler.stop');
        const byId = new Map(profile.nodes.map((n) => [n.id, n])),
          parent = new Map();
        for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
        const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
        const self = new Map(),
          total = new Map();
        profile.samples.forEach((id, i) => {
          const dt = profile.timeDeltas[i] / 1000,
            n = byId.get(id);
          self.set(name(n), (self.get(name(n)) ?? 0) + dt);
          const seen = new Set();
          for (let at = id; at !== undefined; at = parent.get(at)) {
            const k = name(byId.get(at));
            if (seen.has(k)) continue;
            seen.add(k);
            total.set(k, (total.get(k) ?? 0) + dt);
          }
        });
        const frames = batches * perBatch,
          top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / frames).toFixed(3).padStart(7)} ms/frame  ${k}`);
        await writeFile(arg('profile'), `== ${label}\nself\n${top(self, 80).join('\n')}\n\ntotal\n${top(total, 300).join('\n')}\n`);
      }
      for (let k = 0; k < sides.length; ++k) {
        // Each part's best batch: the load of other work on the machine only ever adds.
        const best = {};
        for (const n of Object.keys(means[k][0])) best[n] = Math.min(...means[k].map((m) => m[n] ?? 0));
        results[sides[k]][label] = { best, census: census[k] };
        console.log(`\n== ${label} (${sides[k]})`);
        console.log('  census', JSON.stringify(census[k]));
        for (const [n, v] of Object.entries(best)) console.log(`  ${n.padEnd(22)} ${v.toFixed(2).padStart(7)}`);
      }
      for (const c of contexts) await c.close();
    }
  if (arg('json', null)) await writeFile(arg('json'), JSON.stringify(results, null, 1));
} finally {
  await browser?.close();
  for (const s of await Promise.all(servers)) await s.close();
}
