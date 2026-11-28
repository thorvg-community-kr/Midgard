// The frame of a siege, measured in the real app: headless Chromium on the real GPU at 1400x900, the game driven
// frame by frame at 60 Hz (one engine tick a frame), every part of a frame timed on its own.
//   node studies/perf/siege.browser.mjs [--root DIR] [--scenes a14,a06,b14,c14] [--frames 600] [--profile] [--shots DIR]
// Scenes: a = 60 tree children and Odin against 150 monsters at a cave's mouth with his skills going off;
// b = the same against 250; c = a night wave of 120 at the seat with towers shooting. The digits are the zoom.
// `--root` measures another copy of the tree (a snapshot from before a change), so before and after can alternate.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const root = resolve(arg('root', '.'));
const scenes = arg('scenes', 'a14,a06,b14,c14').split(',');
const count = Number(arg('frames', 600));
const profiling = process.argv.includes('--profile');
const shots = arg('shots', null);
const W = 1400,
  H = 900;

const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  cacheDir: resolve(root, '.vite-perf'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;

const install = async () => {
  const [person, gates, monsters, ranks, events, sprouts, stock, band, skills, guide] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/gate-progression.ts'),
    import('/packages/engine/src/town-monsters.ts'),
    import('/packages/engine/src/monster-ranks.ts'),
    import('/packages/engine/src/combat-events.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/odin-stock.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/odin-skills.ts'),
    import('/apps/web/src/native/guide-preferences.ts'),
  ]);
  const models = await import('/packages/engine/src/town-models.ts'),
    catalog = await import('/packages/engine/src/building-catalog.ts');
  guide.setGuidePreference('cards', false);
  const phases = await import('/packages/native-renderer/src/world-phases.ts').catch(() => null);
  const R = events.MonsterRank;
  const host = goldfantasy.host,
    game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk.find((p) => p.race !== person.Race.TreeBorn);
  const spiral = (c, i, n, r0, r1) => {
    const r = r0 + (r1 - r0) * Math.sqrt((i + 0.5) / n);
    return town().grid.nearestWalkable({ x: c.x + Math.cos(i * 2.39996) * r, y: c.y + Math.sin(i * 2.39996) * r });
  };
  const gear = ['sword', 'sword', 'iron-mace', 'longbow', 'flint-spear', 'wooden-sword'];
  const p = (window.perf = {
    phases: phases?.worldPhases,
    scene: null,
    clock: 0,
    keep: [],
    /** A monster of the place, rank by turn, raider of the seat when `prey` is given. */
    monster(i, at, prey) {
      const t = town(),
        kind = t.world.dungeons()[p.scene.gate].kind,
        m = new person.Monster(t.nextMonster++, p.scene.gate, { ...at });
      m.home = { ...at };
      m.health = monsters.breedOf(kind).health * 3;
      ranks.rankMonster(m, i % 13 === 0 ? R.Brute : i % 4 === 0 ? R.Grunt : R.Swarmer);
      m.health *= 3;
      m.vigor = m.health;
      if (prey !== undefined) {
        m.raider = true;
        m.prey = prey;
      }
      t.beasts.push(m);
      return m;
    },
    units(n, centre) {
      const t = town();
      for (const [id, k] of [['sword', 20], ['iron-mace', 10], ['longbow', 12], ['flint-spear', 10], ['wooden-sword', 10], ['shield', 20], ['iron-shield', 20], ['helmet', 20], ['mail-armor', 20]])
        stock.addStock(t, id, Math.ceil((k * n) / 60));
      for (let i = 0; i < n; ++i) sprouts.makeSprout(t, i % 4, spiral(centre, i, n, 0.6, 3.2));
      band.setShare(t, 1);
      for (const u of t.folk) if (u.race === person.Race.TreeBorn) p.keep.push([u, u.health]);
    },
    stage(kind, zoom) {
      const t = town(),
        o = odin();
      t.summonRaid = () => {};
      t.told.push('packs', 'gate', 'thought', 'monster', 'raid', 'wave', 'odin-skill', 'roots', 'gungnir', 'call');
      o.level = 7;
      p.keep = [[o, o.health]];
      const gate = gates.gateOrder(t)[0],
        site = t.world.dungeons()[gate];
      site.discovered = true;
      const mouth = t.grid.nearestWalkable(monsters.monsterEntrance(site));
      p.scene = { kind, zoom, gate, mouth, monsters: kind === 'b' ? 250 : kind === 'a' ? 150 : 120 };
      if (kind === 'c') {
        // The seat: a finished camp with four watchtowers round it, at night.
        const at = t.grid.nearestWalkable({ x: t.world.camp().x + 3, y: t.world.camp().y }),
          camp = new models.Building(t.nextId++, catalog.Structure.Camp, at, 0, 0);
        camp.village = 0;
        t.placed.push(camp);
        t.foundSettlement(camp.id);
        for (let k = 0; k < 4; ++k) {
          const a = 0.8 + (k * Math.PI) / 2,
            spot = t.grid.nearestWalkable({ x: camp.center.x + Math.cos(a) * 4.5, y: camp.center.y + Math.sin(a) * 4.5 }),
            tower = new models.Building(t.nextId++, catalog.Structure.Watchtower, spot, 0, 0);
          tower.village = 0;
          t.placed.push(tower);
        }
        ++t.changes;
        t.editHour(22);
        p.scene.centre = camp.center;
        p.scene.prey = camp.id;
        o.position = t.grid.nearestWalkable({ x: camp.center.x, y: camp.center.y + 2 });
        p.units(60, o.position);
        for (let i = 0; i < 120; ++i) p.monster(i, spiral(camp.center, i, 120, 7, 12), camp.id);
      } else {
        t.editHour(11);
        // Odin a few strides out of the mouth with his sixty, the place's crowd round its mouth.
        const way = [...t.grid.path(t.world.camp(), mouth)].reverse();
        let back = mouth;
        for (let i = 1, left = 5; i < way.length; ++i) {
          const leg = Math.hypot(way[i].x - way[i - 1].x, way[i].y - way[i - 1].y);
          if (leg >= left) {
            back = { x: way[i - 1].x + ((way[i].x - way[i - 1].x) * left) / leg, y: way[i - 1].y + ((way[i].y - way[i - 1].y) * left) / leg };
            break;
          }
          left -= leg;
        }
        o.position = t.grid.nearestWalkable(back);
        p.scene.centre = mouth;
        p.units(60, o.position);
        for (let i = 0; i < p.scene.monsters; ++i) p.monster(i, spiral(mouth, i, p.scene.monsters, 1.5, kind === 'b' ? 9 : 7.5));
      }
      o.path = [];
      for (let y = -14; y <= 14; ++y) t.reveal(o.position.x, o.position.y, 16);
      ++t.changes;
      game().camera.zoom = zoom;
      if (kind !== 'c') band.bandAttack(t, 'dungeon', gate);
      game().paused = false;
    },
    /** Nobody of Odin's side falls; the crowd is kept at its number by fresh monsters from the mouth or the dark. */
    upkeep(frame) {
      const t = town();
      for (const [u, health] of p.keep)
        if (u.health < health) {
          u.health = health;
          u.downedAt = -1;
        }
      const o = odin();
      if (frame % 6 === 0) {
        skills.castOdinSkill(t, 'gungnir');
        skills.castOdinSkill(t, 'roots');
        skills.castOdinSkill(t, 'call');
      }
      if (frame % 30 === 0) {
        let alive = 0;
        for (const m of t.beasts) if (m.health > 0 && !m.insideLair && m.animal === null) ++alive;
        const c = p.scene.kind === 'c' ? p.scene.centre : p.scene.mouth;
        for (let i = alive; i < p.scene.monsters; ++i)
          p.monster(i, spiral(c, i, p.scene.monsters, p.scene.kind === 'c' ? 10 : 0.5, p.scene.kind === 'c' ? 13 : 2.5), p.scene.prey);
      }
      game().camera.zoom = p.scene.zoom;
      // A roused guardian stops the game with an alert; the player goes on at once, as with Space.
      if (game().paused) {
        game().paused = false;
        if (game().combatHud) game().combatHud.autoPause = null;
      }
      void o;
    },
    /** Wraps a method of one object so its time lands in `parts[name]`; re-entrant calls are counted once. */
    wrap(target, method, name) {
      const original = target[method];
      let depth = 0;
      target[method] = function (...a) {
        if (depth++) {
          try {
            return original.apply(this, a);
          } finally {
            --depth;
          }
        }
        const from = performance.now();
        try {
          return original.apply(this, a);
        } finally {
          --depth;
          p.parts[name] = (p.parts[name] ?? 0) + performance.now() - from;
        }
      };
    },
    instrument() {
      if (p.instrumented) return;
      p.instrumented = true;
      const g = game();
      p.wrap(g.town, 'advance', 'tick');
      p.wrap(g, 'dispatchWork', 'tick');
      p.wrap(g.renderer, 'update', 'world update');
      // The steps of the world's update, where this copy of the renderer tells them.
      const update = g.renderer.update;
      g.renderer.update = function (...a) {
        p.phaseAt = performance.now();
        return update.apply(this, a);
      };
      if (p.phases)
        p.phases.mark = (step) => {
          const now = performance.now();
          p.parts[`  ${step}`] = (p.parts[`  ${step}`] ?? 0) + now - p.phaseAt;
          p.phaseAt = now;
        };
      p.wrap(g.renderer.adapter, 'sync', 'world sync');
      p.wrap(g, 'hud', 'hud');
      p.wrap(g.context, 'end', 'hud end');
      p.wrap(goldfantasy.app, 'render', 'app render');
      p.wrap(goldfantasy.app, 'presented', 'picking');
      p.wrap(host.canvas, 'update', 'tvg update');
      p.wrap(host.canvas, 'render', 'tvg render');
      if (host.hud?.canvas) {
        p.wrap(host.hud.canvas, 'update', 'tvg hud');
        p.wrap(host.hud.canvas, 'render', 'tvg hud');
      }
      p.gl = host.canvas && document.querySelector('canvas').getContext('webgl2');
    },
    frame(i) {
      p.upkeep(i);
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
      for (let i = 0; i < n; ++i) out.push(p.frame(p.frameNo++));
      return out;
    },
    frameNo: 0,
    experiment(name) {
      const g = game(), r = g.renderer, update = r.update;
      if (name === 'still' || name === 'swap') {
        g.paused = true;
        p.upkeep = () => {};
      }
      if (name === 'swap')
        r.update = function (...a) {
          update.apply(this, a);
          if (p.frameNo % 2) {
            const c = r.objects.children.slice();
            [c[0], c[1]] = [c[1], c[0]];
            r.objects.children = c;
            r.objects.version++;
            r.adapter.sync(r.root);
          }
        };
      // Every frame as if something on the map changed: what a rebuild of the world's objects and walk grid costs.
      if (name === 'rebuild') {
        const upkeep = p.upkeep;
        p.upkeep = (i) => {
          upkeep(i);
          ++town().changes;
        };
      }
      // Who bumps `town.changes` (which rebuilds the walk grid and the world's objects), with where from.
      if (name === 'changes') {
        const t = town();
        let value = t.changes;
        p.bumps = {};
        Object.defineProperty(t, 'changes', {
          get: () => value,
          set: (v) => {
            value = v;
            const at = new Error().stack.split('\n').slice(2, 6).map((l) => l.trim().replace(/\(?http:\/\/[^/]+/, '').replace(/\?[^:]*/, '')).join(' < ');
            p.bumps[at] = (p.bumps[at] ?? 0) + 1;
          },
        });
      }
      // What the crowd of one side costs ThorVG: the game runs as ever, that side is switched off after layout.
      // The world's sync with nothing changed, repeated: the cost of walking the retained tree alone.
      if (name === 'syncbench') {
        let nodes = 0;
        const walk = (n) => {
          if (!n.alpha) return;
          nodes++;
          if (n.children) n.children.forEach(walk);
        };
        walk(r.root);
        const from = performance.now();
        for (let i = 0; i < 50; ++i) r.adapter.sync(r.root);
        console.log(`sync of ${nodes} shown nodes, nothing changed: ${((performance.now() - from) / 50).toFixed(3)} ms`);
      }
      // How many paints the bands send again a frame (each is prepared anew by ThorVG).
      if (name === 'bandstats') {
        const adapter = r.adapter,
          cut = adapter.cutBand;
        adapter.cutBand = function (band, keep) {
          p.parts['re-sent paints'] = (p.parts['re-sent paints'] ?? 0) + band.childPaints.length - keep;
          return cut.call(this, band, keep);
        };
      }
      // Every other shape of each monster switched off: what fewer shapes a monster would save.
      if (name === 'halfmonsters')
        r.update = function (...a) {
          update.apply(this, a);
          for (const v of r.beasts.values()) {
            let k = 0;
            const walk = (n) => (n.children ? n.children.forEach(walk) : k++ % 2 && n.alpha && n.opacity(0));
            walk(v.paint);
          }
          r.adapter.sync(r.root);
        };
      if (name === 'nomonsters' || name === 'nounits')
        r.update = function (...a) {
          update.apply(this, a);
          const odinId = odin().id;
          for (const [id, v] of name === 'nomonsters' ? r.beasts : [...r.figures, ...(r.sprouts ?? [])])
            if (name === 'nomonsters' || id !== odinId) v.paint.opacity(0);
          r.adapter.sync(r.root);
        };
    },
    /** Shapes and scenes drawn, by the kind of thing they belong to. */
    census() {
      const r = game().renderer,
        out = { objects: r.objects.children.length },
        kindOf = new Map();
      for (const [id, v] of r.beasts) kindOf.set(v.paint, 'monster');
      for (const [id, v] of r.figures) kindOf.set(v.paint, 'figure');
      for (const [id, v] of r.sprouts ?? []) kindOf.set(v.paint, 'sprout');
      const walk = (node, kind) => {
        if (!node.alpha) return;
        kind = kindOf.get(node) ?? kind;
        const key = node.children ? `${kind} scenes` : `${kind} shapes`;
        out[key] = (out[key] ?? 0) + 1;
        if (node.children) for (const c of node.children) walk(c, kind);
      };
      walk(r.root, 'world');
      return out;
    },
    count() {
      const t = town();
      const doing = {};
      for (const u of t.folk) doing[u.activity] = (doing[u.activity] ?? 0) + 1;
      return {
        units: t.folk.filter((u) => u.race === person.Race.TreeBorn && u.health > 0).length,
        monsters: t.beasts.filter((m) => m.health > 0 && !m.insideLair && m.animal === null).length,
        zoom: game().camera.zoom,
        doing,
        paints: game().renderer.adapter.retainedPaintCount,
        census: p.census(),
        odin: odin().position, mouth: p.scene.mouth, m0: t.beasts.filter((m) => m.animal === null).slice(-3).map((m) => [m.position, m.health, m.insideLair]), cam: [game().camera.x, game().camera.y],
      };
    },
  });
};

const percentile = (values, q) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const results = {};
  for (const scene of scenes) {
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    page.on('console', (m) => m.text().startsWith('sync of') && console.log(m.text()));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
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
    await page.mouse.move(W - 40, 60);
    await page.evaluate(install);
    const kind = scene[0],
      zoom = Number(scene.slice(1)) / 10;
    await page.evaluate(([kind, zoom]) => {
      perf.clock = window.walkClock;
      perf.stage(kind, zoom);
      perf.instrument();
    }, [kind, zoom]);
    // Settle: the crowd meets, the first skills go off, the paints are made.
    await page.evaluate(() => perf.run(150));
    const before = await page.evaluate(() => perf.count());
    let cdp;
    if (profiling) {
      cdp = await context.newCDPSession(page);
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
      await cdp.send('Profiler.start');
    }
    const experiment = arg('experiment', null);
    if (experiment) await page.evaluate((experiment) => perf.experiment(experiment), experiment);
    const records = [];
    for (let k = 0; k < count; k += 100) records.push(...(await page.evaluate((n) => perf.run(n), Math.min(100, count - k))));
    const after = await page.evaluate(() => perf.count());
    if (experiment === 'changes') console.log(JSON.stringify(await page.evaluate(() => perf.bumps), null, 1));
    const names = [...new Set(records.flatMap((r) => Object.keys(r)))];
    const summary = {};
    for (const name of names) {
      const v = records.map((r) => r[name] ?? 0);
      summary[name] = {
        median: +percentile(v, 0.5).toFixed(2),
        mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2),
        p95: +percentile(v, 0.95).toFixed(2),
        max: +Math.max(...v).toFixed(2),
      };
    }
    const frameTimes = records.map((r) => r.frame);
    summary.over16 = frameTimes.filter((v) => v > 16.7).length;
    summary.over33 = frameTimes.filter((v) => v > 33.3).length;
    // The worst frames and their parts.
    summary.worst = records
      .map((r, i) => ({ i, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, +v.toFixed(1)])) }))
      .sort((a, b) => b.frame - a.frame)
      .slice(0, 5);
    results[scene] = { before, after, summary };
    console.log(`\n== ${scene} (${root.split('/').pop()}) units ${before.units}/${after.units} monsters ${before.monsters}/${after.monsters} zoom ${before.zoom} paints ${after.paints}`);
    console.log(JSON.stringify(before.doing), JSON.stringify(after.census));
    for (const name of names) console.log(`  ${name.padEnd(14)} median ${String(summary[name].median).padStart(6)}  mean ${String(summary[name].mean).padStart(6)}  p95 ${String(summary[name].p95).padStart(6)}  max ${String(summary[name].max).padStart(6)}`);
    console.log(`  frames over 16.7 ms: ${summary.over16}/${records.length}, over 33.3 ms: ${summary.over33}`);
    for (const w of summary.worst) console.log('  worst', JSON.stringify(w));
    if (profiling) {
      const { profile } = await cdp.send('Profiler.stop');
      const byId = new Map(profile.nodes.map((n) => [n.id, n])),
        parent = new Map();
      for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
      const label = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
      const self = new Map(),
        total = new Map();
      profile.samples.forEach((id, i) => {
        const dt = profile.timeDeltas[i] / 1000;
        const n = byId.get(id);
        self.set(label(n), (self.get(label(n)) ?? 0) + dt);
        const seen = new Set();
        for (let at = id; at !== undefined; at = parent.get(at)) {
          const k = label(byId.get(at));
          if (seen.has(k)) continue;
          seen.add(k);
          total.set(k, (total.get(k) ?? 0) + dt);
        }
      });
      // Line ticks of the functions named by --lines (comma separated): where inside them the time goes.
      const lines = {};
      for (const name of (arg('lines', '') || '').split(',').filter(Boolean))
        for (const n of profile.nodes)
          if (n.callFrame.functionName === name)
            for (const t of n.positionTicks ?? []) {
              const k = `${name} ${n.callFrame.url.split('/').pop().split('?')[0]}:${t.line}`;
              lines[k] = (lines[k] ?? 0) + t.ticks;
            }
      const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / count).toFixed(3).padStart(7)} ms/frame  ${k}`);
      const text = `== ${scene}\nself\n${top(self, 60).join('\n')}\n\nlines (samples)\n${Object.entries(lines).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k, v]) => `${String(v).padStart(6)}  ${k}`).join('\n')}\n\ntotal\n${top(total, 400).join('\n')}\n`;
      const file = resolve(root, `artifacts/refactor/opus-perf/profile-${scene}.txt`);
      await mkdir(resolve(root, 'artifacts/refactor/opus-perf'), { recursive: true });
      await writeFile(file, text);
      console.log('  profile', file);
    }
    if (shots) {
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: resolve(shots, `${scene}.png`) });
    }
    await context.close();
  }
  if (arg('json', null)) await writeFile(arg('json'), JSON.stringify(results, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
