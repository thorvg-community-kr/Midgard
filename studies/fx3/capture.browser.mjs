// The missing small effects, in the real app (artifacts/refactor/opus-fx3): a building finished and razed, a load put
// down, a new tree child landing from its hop, footprints in snow and a watchtower's arrows. Frames are driven at 60 a
// second (one engine tick a frame) on the presented clock; the setup is the step-dust study's.
//   node studies/fx3/capture.browser.mjs [--root DIR] [--label before|after] [--scenes a,b]
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const root = resolve(arg('root', '.')),
  label = arg('label', 'after'),
  pick = arg('scenes', null)?.split(','),
  out = resolve(arg('out', 'artifacts/refactor/opus-fx3'), label),
  W = 960,
  H = 600;
await mkdir(out, { recursive: true });

const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  cacheDir: resolve(root, '.vite-fx3'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;

const install = async () => {
  const [person, sprouts, band, types, climate, roads, raids, models, catalog, ranks, gates] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/world-types.ts'),
    import('/packages/engine/src/climate.ts'),
    import('/packages/engine/src/road-network.ts'),
    import('/packages/engine/src/raid-progression.ts'),
    import('/packages/engine/src/town-models.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/packages/engine/src/monster-ranks.ts'),
    import('/packages/engine/src/gate-progression.ts'),
  ]);
  const { project } = await import('/packages/engine/src/geometry.ts');
  const events = await import('/packages/engine/src/combat-events.ts');
  const bandState = await import('/packages/engine/src/odin-band-state.ts');
  const loads = await import('/packages/engine/src/ground-loads.ts');
  const paint = await import('/packages/native-renderer/src/paint.ts');
  const { liveParticles } = await import('/packages/native-renderer/src/particles/particle-system.ts');
  const game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  const s = (window.study = {
    clock: window.walkClock,
    parts: {},
    home: { ...odin().position },
    /** Clears a square about home to one ground, with no trees, and puts Odin and `n` tree children there. */
    stage({ ground, n, zoom, rain }) {
      const t = town(),
        o = odin(),
        h0 = (s.site = s.focus = null, s.dropping = false, s.dropEvery = s.dropWhat = undefined, s.slaying = 0, s.slain = 0),
        h = (s.home = ground === 'frost' ? s.place([types.Terrain.Frost]) : { x: t.world.camp().x + 4, y: t.world.camp().y });
      raids.setInvasionDials({ stream: false });
      t.beasts.length = 0;
      t.animals.length = 0;
      t.summonRaid = () => {};
      // No level is gained here: a choice would stop the game in the middle of a capture.
      t.rewardExperience = () => {};
      t.folk.splice(1);
      Object.assign(t.band, new bandState.Band());
      for (let y = Math.floor(h.y) - 30; y < h.y + 30; ++y)
        for (let x = Math.floor(h.x) - 30; x < h.x + 30; ++x)
          if (t.world.inside(x, y)) Object.assign(t.world.at(x, y), { trees: 0, revealed: true });
      t.network.list = [];
      t.roadChanges++;
      if (ground === 'road') t.network.add([roads.sharpAnchor({ x: h.x - 14, y: h.y + 0.5 }), roads.sharpAnchor({ x: h.x + 16, y: h.y + 0.5 })], 1);
      t.editHour?.(11);
      t.weather().force(rain ? climate.Weather.Rain : climate.Weather.Clear, rain ? 1 : 0);
      ++t.changes;
      o.position = t.grid.nearestWalkable({ x: h.x - 8, y: h.y + 0.5 });
      o.path = [];
      t.orderStop([o.id]);
      for (let i = 0; i < n; ++i) {
        const r = 0.6 + 2.6 * Math.sqrt((i + 0.5) / n),
          at = t.grid.nearestWalkable({ x: o.position.x - 1.5 + Math.cos(i * 2.39996) * r, y: o.position.y + Math.sin(i * 2.39996) * r });
        sprouts.makeSprout(t, i % 4, at, i % 3 ? 'worker' : 'worker');
        t.folk.at(-1).wakeAt = -1;
      }
      band.setShare(t, 1);
      game().camera.zoom = zoom;
      game().paused = false;
    },
    /** The middle of the widest stretch of open ground of these kinds, away from the map's edge. */
    place(kinds) {
      const t = town(), m = t.world;
      let best = null, most = -Infinity;
      for (let y = 20; y < m.height() - 20; y += 4)
        for (let x = 20; x < m.width() - 20; x += 4) {
          let k = 0;
          for (let dy = -10; dy <= 10; dy += 2) for (let dx = -14; dx <= 14; dx += 2) { const g = m.at(x + dx, y + dy).terrain; if (kinds.includes(g)) ++k; else if (![types.Terrain.Forest, types.Terrain.Sand].includes(g)) k -= 3; }
          if (k > most) { most = k; best = { x: x + 0.5, y: y + 0.5 }; }
        }
      return best;
    },
    /** A few raiders of the thought walking toward the band, for the monsters' dust. */
    monsters(n) {
      const t = town(),
        o = odin(),
        gate = gates.gateOrder(t)[0];
      for (let i = 0; i < n; ++i) {
        const at = t.grid.nearestWalkable({ x: o.position.x + 8 + (i % 4) * 0.9, y: o.position.y - 3 + Math.floor(i / 4) * 0.9 }),
          m = new person.Monster(t.nextMonster++, gate, at);
        m.home = { ...at };
        m.health = m.vigor = 400;
        ranks.rankMonster(m, i % 5 === 0 ? events.MonsterRank.Brute : events.MonsterRank.Grunt);
        m.raider = true;
        t.beasts.push(m);
      }
    },
    /** A site with all it needs delivered, and `n` tree children set to build it. */
    work({ n, zoom }) {
      s.stage({ ground: 'grass', n, zoom });
      const t = town(),
        h = s.home,
        b = new models.Building(t.nextId++, catalog.Structure.Lumberyard, t.grid.nearestWalkable({ x: h.x, y: h.y }), 0, 0);
      b.progress = 0.05;
      b.village = 0;
      b.materials.required = catalog.structureSpec(catalog.Structure.Lumberyard).cost;
      Object.assign(b.materials.delivered, { wood: 99, stone: 99 });
      t.placed.push(b);
      ++t.changes;
      band.setShare(t, 0);
      const crew = t.folk.slice(1);
      crew.forEach((p, i) => (p.position = t.grid.nearestWalkable({ x: b.center.x - 2 + (i % 4), y: b.center.y + 2.5 + Math.floor(i / 4) })));
      t.orderBuild(crew.map((p) => p.id), b.id);
      odin().position = t.grid.nearestWalkable({ x: b.center.x - 5, y: b.center.y + 3 });
      s.site = b;
      s.focus = { x: b.center.x, y: b.center.y + 1 };
    },
    /** Wood laid on the ground beside Odin now and then, drawn into him as he walks past. */
    pickup() {
      s.stage({ ground: 'grass', n: 0, zoom: 6 });
      s.dropping = true;
    },
    /** Odin standing, a load of stone laid beside him now and then: the arrival seen close. */
    pickupStill() {
      s.stage({ ground: 'grass', n: 0, zoom: 4 });
      s.focus = { ...odin().position };
      s.dropping = true;
      s.dropEvery = 8;
      s.dropWhat = catalog.Product.Stone;
    },
    drop(k) {
      const t = town(), o = odin(), a = k * 2.2;
      loads.layLoad(t, t.grid.nearestWalkable({ x: o.position.x + Math.cos(a) * 2.6, y: o.position.y + Math.sin(a) * 2.6 }), s.dropWhat ?? catalog.Product.Wood, 1 + (k % 3));
    },
    /** One raider of the thought at `at`, of `health`. */
    foe(at, health, rank = events.MonsterRank.Grunt) {
      const t = town(),
        m = new person.Monster(t.nextMonster++, gates.gateOrder(t)[0], t.grid.nearestWalkable(at));
      m.home = { ...m.position };
      ranks.rankMonster(m, rank);
      m.health = m.vigor = health;
      m.raider = true;
      t.beasts.push(m);
      return m;
    },
    /** A kill by Odin's own spear, one far from him by two warriors at the base, or a crowd fight beside him. */
    kills(kind) {
      const zoom = kind === 'crowd' ? 2.46 : 6;
      s.stage({ ground: 'grass', n: 0, zoom });
      const t = town(), o = odin();
      if (kind === 'near') {
        s.foe({ x: o.position.x + 0.7, y: o.position.y + 0.2 }, 1);
        s.foe({ x: o.position.x + 2.5, y: o.position.y - 1.5 }, 1);
        s.focus = { ...o.position };
        s.slaying = 45;
        s.slayOdin = true;
      } else if (kind === 'walkup') {
        // A kill by two warriors some way off, then Odin walks up to where it fell.
        const at = t.grid.nearestWalkable({ x: o.position.x + 8.2, y: o.position.y });
        for (let i = 0; i < 3; ++i) sprouts.makeSprout(t, i, t.grid.nearestWalkable({ x: at.x - 1 + i * 0.6, y: at.y + 1 }), 'warrior');
        band.setShare(t, 0);
        s.foe({ x: at.x + 0.6, y: at.y - 0.2 }, 30);
        s.foe({ x: at.x + 1.2, y: at.y + 0.6 }, 30);
        s.focus = { x: (o.position.x + at.x) / 2, y: (o.position.y + at.y) / 2 };
        s.slaying = 25;
        s.slayOdin = false;
        game().camera.zoom = 2.46;
      } else if (kind === 'far') {
        const at = t.grid.nearestWalkable({ x: o.position.x + 18, y: o.position.y - 2 });
        for (let i = 0; i < 3; ++i) sprouts.makeSprout(t, i, t.grid.nearestWalkable({ x: at.x - 1 + i * 0.6, y: at.y + 1 }), 'warrior');
        band.setShare(t, 0);
        s.foe({ x: at.x + 0.6, y: at.y - 0.2 }, 30);
        s.foe({ x: at.x + 1.6, y: at.y + 0.6 }, 30);
        s.focus = at;
        s.slaying = 45;
        s.slayOdin = false;
      } else {
        for (let i = 0; i < 40; ++i) {
          const r = 0.6 + 2.6 * Math.sqrt((i + 0.5) / 40);
          sprouts.makeSprout(t, i % 4, t.grid.nearestWalkable({ x: o.position.x - 1 + Math.cos(i * 2.4) * r, y: o.position.y + Math.sin(i * 2.4) * r }), i % 3 ? 'warrior' : 'archer');
        }
        band.setShare(t, 1);
        for (let i = 0; i < 30; ++i) s.foe({ x: o.position.x + 5 + (i % 6) * 0.8, y: o.position.y - 2.5 + Math.floor(i / 6) * 0.8 }, 25, i % 7 ? events.MonsterRank.Grunt : events.MonsterRank.Brute);
        s.focus = { x: o.position.x + 3, y: o.position.y };
        s.slaying = 4;
        s.slayOdin = false;
      }
    },
    steer(x, y, push) {
      const t = town();
      if (!x && !y) {
        t.odinDirection = undefined;
        t.odinPush = undefined;
        return;
      }
      t.odinDirection = { x, y };
      t.odinPush = push < 1 ? push : undefined;
    },
    /** Kills a live monster of the thought by the nearest of Odin's people (Odin himself with `odin`), as a blow would. */
    slay(odinDoes) {
      const t = town(), o = odin(),
        foe = t.beasts.find((m) => m.health > 0 && m.animal === null);
      if (!foe) return;
      let by = o;
      if (!odinDoes) {
        let gap = Infinity;
        for (const p of t.folk.slice(1)) {
          const d = Math.hypot(p.position.x - foe.position.x, p.position.y - foe.position.y);
          if (d < gap) { gap = d; by = p; }
        }
      }
      t.hurtCreature(foe, 1e6, by);
    },
    frame() {
      if (s.focus) s.look(s.focus);
      if (s.slaying && ++s.slain % s.slaying === 0) s.slay(s.slayOdin);
      const t0 = performance.now();
      goldfantasy.host.render((s.clock += 1 / 60));
      return performance.now() - t0;
    },
    frames(n) {
      for (let i = 0; i < n; ++i) s.frame();
    },
    /** Holds the view on a point between Odin and his band (the follow is soft; this keeps the band framed). */
    look(at) {
      const g = game(),
        p = project(at.x, at.y);
      g.camera.x = p.x;
      g.camera.y = p.y;
      // A view held away from Odin: his follow would cut back to him, so the camera is pinned while a focus is set.
      if (s.focus && !s.pinned) {
        const cam = g.camera;
        s.pinned = { x: p.x, y: p.y };
        for (const k of ['x', 'y']) Object.defineProperty(cam, k, { get: () => s.pinned[k], set: (v) => { if (!s.focus) s.pinned[k] = v; }, configurable: true });
      }
      if (s.pinned) Object.assign(s.pinned, { x: p.x, y: p.y });
    },
    instrument() {
      const g = game(),
        r = g.renderer,
        wrap = (target, method, name) => {
          const original = target[method];
          target[method] = function (...a) {
            const from = performance.now();
            try {
              return original.apply(this, a);
            } finally {
              s.parts[name] = (s.parts[name] ?? 0) + performance.now() - from;
            }
          };
        };
      wrap(r, 'update', 'update');
      // Every outline sent to ThorVG anew (particle batches, shadows, bars): what ThorVG must prepare again.
      const curved = paint.ShapeNode.prototype.curved;
      paint.ShapeNode.prototype.curved = function (...a) {
        s.parts.outlines = (s.parts.outlines ?? 0) + 1;
        return curved.apply(this, a);
      };
      wrap(r.adapter, 'sync', 'sync');
      const cut = r.adapter.cutBand;
      if (cut)
        r.adapter.cutBand = function (b, keep) {
          s.parts.resent = (s.parts.resent ?? 0) + b.childPaints.length - keep;
          return cut.call(this, b, keep);
        };
    },
    live() {
      const p = liveParticles(game().renderer);
      return p ? p.live : 0;
    },
    sprouts: () => game().renderer.sprouts.size,
  });
};


/** The scenes of this study, added to the step-dust study's helpers. */
const installMore = async () => {
  const catalog = await import('/packages/engine/src/building-catalog.ts');
  const models = await import('/packages/engine/src/town-models.ts');
  const sprouts = await import('/packages/engine/src/sprouts.ts');
  const band = await import('/packages/engine/src/odin-band.ts');
  const events = await import('/packages/engine/src/combat-events.ts');
  const climate = await import('/packages/engine/src/climate.ts');
  const loads = await import('/packages/engine/src/ground-loads.ts');
  const { particleCensus } = await import('/packages/native-renderer/src/particles/particle-draw.ts');
  const t = () => goldfantasy.app.gameSession.game.town;
  Object.assign(study, {
    census: () => JSON.stringify(particleCensus(goldfantasy.app.gameSession.game.renderer)),
    /** A row of sites of these kinds beside Odin, half built: `finish` completes them one after another. */
    sites(kinds, zoom, snowy) {
      study.stage({ ground: 'grass', n: 0, zoom });
      if (snowy) {
        const sky = t().weather();
        sky.force(climate.Weather.Snow, 0.15);
        Object.assign(sky.climate, { snow: 1, temperature: -6 });
      }
      const town = t(), h = study.home;
      study.built = kinds.map((kind, i) => {
        const b = new models.Building(town.nextId++, catalog.Structure[kind], town.grid.nearestWalkable({ x: h.x - 6 + i * 5, y: h.y - 1 }), 0, 0);
        b.progress = 0.6;
        b.village = 0;
        b.faction = town.controlFaction;
        b.materials.required = catalog.structureSpec(b.kind).cost;
        town.placed.push(b);
        return b;
      });
      ++town.changes;
      study.focus = { x: h.x - 6 + (kinds.length - 1) * 2.5, y: h.y - 1 };
    },
    finish(i, look) {
      const b = study.built[i];
      if (look) study.focus = { x: b.center.x, y: b.center.y };
      b.progress = 1;
      b.health = 1;
      ++t().changes;
    },
    raze(i) {
      const b = study.built[i];
      study.focus = { x: b.center.x, y: b.center.y };
      b.health = 0.2;
      study.frames(2);
      t().raze(b.id);
    },
    /** Loads laid on the ground beside Odin, out of his pull, one at a time. */
    loads(zoom) {
      study.stage({ ground: 'grass', n: 0, zoom });
      const o = t().folk[0];
      study.focus = { x: o.position.x + 2.6, y: o.position.y + 0.4 };
    },
    lay(k) {
      const town = t(), o = town.folk[0], kinds = [catalog.Product.Wood, catalog.Product.Stone, catalog.Product.Wood];
      loads.layLoad(town, town.grid.nearestWalkable({ x: o.position.x + 2.2 + (k % 3) * 0.7, y: o.position.y - 0.4 + (k % 2) * 0.9 }), kinds[k % 3], 1);
    },
    /** Trees about Odin given life one after another (two per tree from the choice taken twice). */
    life(zoom, ground) {
      study.stage({ ground, n: 0, zoom });
      const town = t(), o = town.folk[0], w = town.world;
      town.told.push('perk:life:more', 'perk:life:more');
      // The new children stay where they stand up, so their landing is seen.
      band.setShare(town, 0);
      town.orderStop = town.orderStop.bind(town);
      study.trees = [];
      for (let k = 0; k < 3; ++k) {
        const x = Math.floor(o.position.x) + 1 + k * 2, y = Math.floor(o.position.y) + (k % 2);
        w.at(x, y).trees = 1;
        town.sceneryChanged(y * w.width() + x);
        study.trees.push(y * w.width() + x);
      }
      study.focus = { x: o.position.x + 2, y: o.position.y };
    },
    give(k) {
      const w = t().world, cell = study.trees[k];
      study.focus = { x: (cell % w.width()) + 0.5, y: Math.floor(cell / w.width()) + 0.8 };
      sprouts.beginGiveLife(t(), cell);
    },
    /** Odin and a band walking across snow. */
    snow(n, zoom) {
      study.stage({ ground: 'grass', n, zoom });
      const sky = t().weather();
      sky.force(climate.Weather.Snow, 0.2);
      Object.assign(sky.climate, { snow: 1, temperature: -6 });
    },
    /** A finished watchtower with raiders coming within its reach. */
    tower(zoom) {
      study.stage({ ground: 'grass', n: 0, zoom });
      const town = t(), h = study.home;
      const b = new models.Building(town.nextId++, catalog.Structure.Watchtower, town.grid.nearestWalkable({ x: h.x, y: h.y - 2 }), 0, 0);
      b.village = 0;
      b.faction = town.controlFaction;
      town.placed.push(b);
      ++town.changes;
      study.tower = b;
      for (let i = 0; i < 6; ++i) study.foe({ x: h.x + 3 + (i % 3) * 0.8, y: h.y + 2 + Math.floor(i / 3) * 1.2 }, 6);
      study.focus = { x: h.x + 1.2, y: h.y - 0.6 };
    },
  });
};

const percentile = (values, q) => {
  const v = [...values].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.floor(q * v.length))];
};

try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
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
    await page.waitForFunction(() => { goldfantasy.host.render((window.walkClock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await frames(28);
    await page.evaluate(async () => (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false));
    for (let i = 0; i < 8; i++) {
      const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
      if (!ok) break;
      await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
      await frames(2);
    }
    await page.mouse.move(W - 4, H - 4);
    await page.evaluate(install);
    await page.evaluate(installMore);
    return { page, context };
  };
  const film = async (page, dir, steps) => {
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    let k = 0;
    for (const step of steps) {
      await page.evaluate(step.before ?? '0');
      if (process.argv.includes('--census')) console.log(step.before, await page.evaluate(() => { study.frames(2); return study.census(); }));
      if (process.argv.includes('--log'))
        console.log(dir.split('/').pop(), step.before, await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town, o = t.folk[0]; return JSON.stringify({ at: o.position, act: o.activity, dir: t.odinDirection, paused: goldfantasy.app.gameSession.game.paused, kids: t.folk.length, mode: goldfantasy.app.current }); }));
      for (let i = 0; i < step.frames; i += 3) {
        await page.evaluate(() => {
          study.frames(3);
          const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
          let x = o.position.x, y = o.position.y;
          const kids = t.folk.slice(1);
          if (kids.length) {
            x = (x + kids.reduce((a, p) => a + p.position.x, 0) / kids.length) / 2;
            y = (y + kids.reduce((a, p) => a + p.position.y, 0) / kids.length) / 2;
          }
          if (study.site) ({ x, y } = study.site.center);
          if (study.focus) ({ x, y } = study.focus);
          if (study.dropping && (study.drops = (study.drops ?? 0) + 1) % (study.dropEvery ?? 7) === 0) study.drop(study.drops / (study.dropEvery ?? 7));
          study.look({ x, y });
          study.frame();
          study.look({ x, y });
          goldfantasy.host.render(study.clock);
        });
        if (step.shoot !== false) await page.screenshot({ path: `${dir}/${String(k++).padStart(3, '0')}.png` });
      }
    }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '15', '-i', `${dir}/%03d.png`, '-loop', '0', '-quality', '80', `${dir}.webp`]);
    // A strip of every fourth frame, for a glance without playing it.
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${dir}/%03d.png`, '-vf', `select='not(mod(n\\,6))',scale=320:-1,tile=4x2`, '-frames:v', '1', `${dir}-strip.png`]);
  };

  const scenes = {
    'finish-close': { setup: "study.sites(['Lumberyard','Storehouse','Cottage','Tent'], 4); study.frames(40)", steps: [0, 1, 2, 3].map((i) => ({ before: `study.finish(${i}, true)`, frames: 42 })) },
    'finish-usual': { setup: "study.sites(['Lumberyard','Storehouse','Cottage','Tent'], 2.6); study.frames(40)", steps: [{ frames: 6 }, { before: 'study.finish(0); study.finish(1)', frames: 45 }, { before: 'study.finish(2); study.finish(3)', frames: 45 }] },
    'razed-close': { setup: "study.sites(['Lumberyard','StoneStore'], 4); study.finish(0); study.finish(1); study.frames(120)", steps: [{ before: 'study.raze(0)', frames: 45 }, { before: 'study.raze(1)', frames: 45 }] },
    'load-close': { setup: 'study.loads(5); study.frames(20)', steps: [0, 1, 2].map((k) => ({ before: `study.lay(${k})`, frames: 30 })) },
    'load-usual': { setup: 'study.loads(2.6); study.frames(20)', steps: [0, 1, 2, 3].map((k) => ({ before: `study.lay(${k})`, frames: 24 })) },
    'hop-close': { setup: "study.life(5, 'grass'); study.frames(20)", steps: [{ before: 'study.give(0)', frames: 120 }, { before: 'study.give(1)', frames: 120 }] },
    'hop-usual': { setup: "study.life(2.6, 'grass'); study.frames(20)", steps: [{ before: 'study.give(0)', frames: 120 }, { before: 'study.give(1)', frames: 120 }] },
    'snow-close': { setup: 'study.snow(12, 5); study.frames(60)', steps: [{ before: 'study.steer(1,-0.15,0.5)', frames: 90 }, { before: 'study.steer(0.2,1,1)', frames: 45 }, { before: 'study.steer(0,0,1)', frames: 60 }] },
    'snow-usual': { setup: 'study.snow(60, 2.6); study.frames(60)', steps: [{ before: 'study.steer(1,-0.15,0.5)', frames: 90 }, { before: 'study.steer(1,-0.15,1)', frames: 60 }, { before: 'study.steer(0,0,1)', frames: 60 }] },
    'tower-close': { setup: 'study.tower(3.2); study.frames(10)', steps: [{ frames: 150 }] },
  };
  // The finished moment, one building at a time (studies for artifacts/refactor/opus-fx3/finished-v2).
  for (const kind of ['Tent', 'Campfire', 'Lumberyard', 'Manor'])
    for (const ground of ['grass', 'snow'])
      for (const [view, zoom] of [['close', 4.5], ['usual', 2.6]])
        scenes[`done-${kind.toLowerCase()}-${ground}-${view}`] = {
          setup: `study.sites(['${kind}'], ${zoom}, ${ground === 'snow'}); study.focus = { x: study.built[0].center.x + 0.6, y: study.built[0].center.y + 0.6 }; study.frames(60)`,
          steps: [{ frames: 3 }, { before: 'study.finish(0)', frames: 66 }],
        };
  for (const [name, scene] of Object.entries(scenes)) {
    if (pick && !pick.includes(name)) continue;
    const { page, context } = await open();
    await page.evaluate(scene.setup);
    await film(page, resolve(out, name), scene.steps);
    console.log(label, name, 'done', await page.evaluate(() => study.live()));
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
