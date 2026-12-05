// What a frame of the endless defence costs, scene by scene, in the real app: headless Chromium on the real GPU.
//   node studies/perf/frame.browser.mjs [--roots BEFORE,AFTER | --root DIR] [--scenes fight240,...] [--views desk,phone]
//       [--zooms usual,wide,close] [--speeds 1,3] [--frames 240] [--live 0|1] [--json FILE] [--shots DIR]
//       [--profile SCENE] [--seed 5] [--tiers 1] [--experiments key=0|1,...] [--hz 30] [--day 1 --begin-day 1]
// --tiers 1 merges a share of every staged crowd (a quarter at the second tier, a tenth at the third, `sprout-merge.ts`);
// --experiments sets switches of `experiments.ts` for the run. --begin-day 1 starts combat after staging the town.
// `--skills N`: with N above 0 Odin's skills (the experiment `odinSkills`) are on and every one of them is at level N,
// casting by itself in the scene, merging off; with 0 the experiment is off. `--skills 5,0 --roots .,.` takes one for
// each side, in turn, on the same tree.
// Scenes (each staged in a new game of the seed, the guide off):
//   quiet     a settlement of 60 tree children at work round some 25 buildings, no enemies
//   walk      160 tree children all following Odin, who walks right
//   fight240  160 against 240 raiders fighting a few strides from Odin, at the nearest place's mouth
//   melee240  160 children and 240 living raiders at the camp, with replacements joining the same fight
//   melee200c100  the same formation with 100 children and 200 raiders, the current gameplay caps
//   fight360  the same with 360
//   horde     240 raiders marching from the nearest place toward Odin, who stands 16 tiles down their way
//   rain      the settlement at night in heavy rain, ten campfires and six torches
//   dusk      the same settlement in clear weather at dusk: long sun shadows giving way inside the fires' light
//   levelup   fight240, Odin gains a level: the cards are dealt, one is taken, the world goes on
//   build     the settlement with the build menu open
//   load      fight240 saved and loaded: the first three seconds after
// Two ways of driving frames:
//   driven  host.render at --hz (default 60). At 30 Hz and speed 1 each draw advances two normal simulation ticks. gl.finish after
//           each frame, every part timed on its own: the split.
//   live    the real frame loop (requestAnimationFrame): the intervals between frames, the ticks each frame ran,
//           long tasks and garbage collection (CDP tracing).
// Nobody of Odin's side falls (health restored each frame); raiders are topped up toward their number, at most 24 every
// 10 frames (times the game's speed).
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const roots = (arg('roots', null) ?? arg('root', '.')).split(',').map((r) => resolve(r));
const sides = roots.length === 2 ? ['before', 'after'] : [roots[0].split('/').pop()];
const sceneNames = arg('scenes', 'quiet,walk,fight240,fight360,horde,rain,levelup,build,load').split(',');
const viewNames = arg('views', 'desk').split(',');
const zoomNames = arg('zooms', 'usual').split(',');
const speeds = arg('speeds', '1').split(',').map(Number);
const count = Number(arg('frames', 240));
const hz = Number(arg('hz', 60)), beginDay = arg('begin-day', '0') === '1';
if (!Number.isFinite(hz) || hz <= 0) throw Error('--hz must be a positive frame rate.');
const repeat = Number(arg('repeat', 1));
const live = arg('live', '1') !== '0';
const seed = Number(arg('seed', 5));
const tiers = arg('tiers', '0') === '1';
const switches = Object.fromEntries((arg('experiments', '') || '').split(',').filter(Boolean).map((kv) => [kv.split('=')[0], kv.split('=')[1] === '1']));
// `--day N`: the campaign in steps on (`campaign-steps.ts`) and that day reached, so the raiders are of its family.
const day = Number(arg('day', 0));
if (day) switches.steps = true;
const shots = arg('shots', null);
const skillsBy = arg('skills', null)?.split(',') ?? null;
const profileScene = arg('profile', null);
// Where profiles, spikes and allocation samples are written.
const outDir = resolve(arg('out', 'artifacts/refactor/opus-perf'));
await mkdir(outDir, { recursive: true });
const views = {
  desk: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  desk1440: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};

async function install(seed) {
  const [person, sprouts, band, catalog, state, raids, monsters, ranks, events, climate, sky, levelUp] = await Promise.all([
    import('/packages/engine/src/person.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/apps/web/src/native/game-app-state.ts'),
    import('/packages/engine/src/raid-progression.ts'),
    import('/packages/engine/src/town-monsters.ts'),
    import('/packages/engine/src/monster-ranks.ts'),
    import('/packages/engine/src/combat-events.ts'),
    import('/packages/engine/src/world-types.ts'),
    import('/packages/engine/src/climate.ts'),
    import('/packages/engine/src/level-up.ts'),
  ]);
  const dayCycle = await import('/packages/engine/src/day-cycle.ts');
  // The live particles and the footfall dust among them, for the dust's budget.
  const [psys, pmotion] = await Promise.all([import('/packages/native-renderer/src/particles/particle-system.ts'), import('/packages/native-renderer/src/particles/particle-motion.ts')]);
  window.particleTally = (r) => {
    const sys = psys.liveParticles(r);
    if (!sys) return null;
    let dust = 0;
    for (let i = 0; i < sys.pool.count; ++i) if (pmotion.recipeOfId(sys.pool.recipe[i]).name === 'step-dust') ++dust;
    return { live: sys.pool.count, dust };
  };
  const gates = await import('/packages/engine/src/gate-progression.ts');
  void ranks;
  const phases = (await import('/packages/native-renderer/src/world-phases.ts').catch(() => null))?.worldPhases;
  const S = catalog.Structure,
    R = events.MonsterRank;
  const host = goldfantasy.host,
    game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk.find((p) => p.race !== person.Race.TreeBorn);
  let lcg = seed * 7919 + 1;
  const rnd = () => (lcg = (Math.imul(lcg, 1103515245) + 12345) >>> 0) / 4294967296;
  const spiral = (c, i, n, r0, r1) => {
    const r = r0 + (r1 - r0) * Math.sqrt((i + 0.5) / n);
    return town().grid.nearestWalkable({ x: c.x + Math.cos(i * 2.39996) * r, y: c.y + Math.sin(i * 2.39996) * r });
  };
  const kinds = ['warrior', 'warrior', 'archer', 'warrior', 'mage', 'warrior', 'archer', 'worker'];
  const p = (window.perf = {
    phases,
    keep: [],
    clock: window.walkClock,
    raiders: 0,
    usualZoom: game().camera.zoom,
    sets() {
      const t = town();
      for (const id of ['homes', 'stores', 'defence', 'workshops']) if (!t.told.includes(`perk:set:${id}`)) t.told.push(`perk:set:${id}`);
      for (const type of ['warrior', 'archer', 'mage']) t.told.push(`perk:type:${type}`);
      // Every level beyond the first is one choice taken: no cards wait.
      odin().level = 1 + t.told.filter((k) => k.startsWith('perk:')).length;
      odin().experience = 0;
    },
    settlement(extra = {}) {
      const t = town(),
        o = odin();
      const campAt = t.grid.nearestWalkable(t.world.camp());
      for (let i = 0; i < 400 && !t.placed.some((b) => b.kind === S.Camp); ++i)
        t.place(S.Camp, { x: campAt.x + Math.cos(i * 2.39996) * i * 0.05, y: campAt.y + Math.sin(i * 2.39996) * i * 0.05 }, 0);
      const list = [S.Tent, S.Storehouse, S.Watchtower, S.Tent, S.WoodStore, S.StoneStore, S.Lumberyard, S.Quarry,
        S.Sawmill, S.Stoneworks, S.Tent, S.Campfire, S.Tent, S.Torch];
      let placed = 0;
      for (let i = 0; i < 1500 && placed < 24; ++i) {
        const r = 5 + 14 * Math.sqrt(i / 1500),
          at = { x: campAt.x + Math.cos(i * 2.39996) * r, y: campAt.y + Math.sin(i * 2.39996) * r };
        if (t.place(list[i % list.length], at, 0)) placed++;
      }
      for (let i = 0, fires = 0, torches = 0; i < 2000 && (fires < (extra.fires ?? 0) || torches < (extra.torches ?? 0)); ++i) {
        const r = 3 + 12 * Math.sqrt(i / 2000),
          at = { x: campAt.x + Math.cos(i * 1.7) * r, y: campAt.y + Math.sin(i * 1.7) * r };
        if (fires < (extra.fires ?? 0)) fires += t.place(S.Campfire, at, 0) ? 1 : 0;
        else torches += t.place(S.Torch, at, 0) ? 1 : 0;
      }
      for (const b of t.placed) b.progress = 1;
      ++t.changes;
      o.position = t.grid.nearestWalkable({ x: campAt.x + 2, y: campAt.y + 5 });
      o.path = [];
      return { campAt, buildings: t.placed.length };
    },
    children(n, at, r0, r1, kindsOf = kinds) {
      const t = town();
      for (let i = 0; i < n; ++i) {
        const p = sprouts.makeSprout(t, i % 2, spiral(at, i, n, r0, r1), kindsOf[i % kindsOf.length]);
        if (window.stageTiers) p.level = i % 20 < 5 ? 2 : i % 20 >= 18 ? 3 : 1;
      }
    },
    gate() {
      const t = town();
      return t.world.dungeons().findIndex((d) => d.kind !== undefined);
    },
    /** Raiders of the stream's own make out of the place's mouth. */
    send(n) {
      const t = town(),
        list = [];
      for (let i = 0; i < n; ++i) list.push(i % 11 === 0 ? R.Brute : i % 7 === 0 ? R.Spitter : i % 3 === 0 ? R.Grunt : R.Swarmer);
      const out = [];
      for (let k = 0; k < list.length; k += 40) out.push(...monsters.sendRanks(t, p.gateIndex, list.slice(k, k + 40)));
      return out;
    },
    melee() {
      const t = town(), o = odin(), centre = t.grid.nearestWalkable(t.world.camp());
      // Approach down the screen, so both wings of the formation fit at the normal playing zoom.
      const spot = (index, count, offset) => spiral({ x: centre.x + offset, y: centre.y + offset }, index, count, 0, 4.5);
      const raiders = () => t.beasts.filter(m => m.health > 0 && !m.insideLair && m.animal === null);
      const place = (m, i) => {
        m.position = spot(i, p.raiders, -1.5);
        m.home = { ...m.position };
        m.path = [];
      };
      o.position = centre;
      o.path = [];
      const children = t.folk.filter(u => u.race === person.Race.TreeBorn);
      children.forEach((u, i) => {
        u.position = spot(i, children.length, 1);
        u.path = [];
      });
      raiders().forEach(place);
      let next = 0;
      p.topUp = false;
      const advance = t.advance.bind(t);
      t.advance = function (...args) {
        const result = advance(...args);
        const missing = p.raiders - raiders().length;
        if (missing > 0) for (const m of p.send(missing)) place(m, next++ % p.raiders);
        return result;
      };
      ++t.changes;
    },
    /** The fight: Odin and 160 a few strides out of the nearest place's mouth, `n` raiders coming out of it. */
    fight(n, strides = 6) {
      const t = town(),
        o = odin();
      p.gateIndex = p.gate();
      const site = t.world.dungeons()[p.gateIndex];
      site.discovered = true;
      t.open[p.gateIndex] = 1;
      const mouth = t.grid.nearestWalkable(monsters.monsterEntrance(site));
      const way = [...t.grid.path(t.world.camp(), mouth)].reverse();
      let back = mouth;
      for (let i = 1, left = strides; i < way.length; ++i) {
        const leg = Math.hypot(way[i].x - way[i - 1].x, way[i].y - way[i - 1].y);
        if (leg >= left) {
          back = { x: way[i - 1].x + ((way[i].x - way[i - 1].x) * left) / leg, y: way[i - 1].y + ((way[i].y - way[i - 1].y) * left) / leg };
          break;
        }
        left -= leg;
      }
      o.position = t.grid.nearestWalkable(back);
      o.path = [];
      p.mouth = mouth;
      p.raiders = n;
      return o.position;
    },
    stage(name, melee) {
      const t = town(),
        o = odin();
      raids.setInvasionDials({ stream: false });
      t.editHour(11);
      p.sets();
      if (name === 'quiet' || name === 'build' || name === 'rain' || name === 'dusk') {
        const { campAt } = p.settlement(name === 'rain' || name === 'dusk' ? { fires: 10, torches: 6 } : {});
        p.children(60, campAt, 2, 14, ['worker']);
        band.setShare(t, 0);
        if (name === 'rain') {
          t.editHour(22);
          t.sky.force(sky.Weather.Rain, 0.9);
        }
        // Dusk: the sun low and long, the night a third come, so the sun's shadows and the fires' both show.
        if (name === 'dusk') t.editHour(24 * (0.5 + dayCycle.daylightHalfSpan(t.yearFraction()) + 0.062));
      } else if (name === 'walk') {
        p.settlement();
        p.children(160, o.position, 0.6, 5);
        band.setShare(t, 1);
      } else if (name === 'horde') {
        p.settlement();
        const at = p.fight(0, 16);
        p.children(160, at, 0.6, 5);
        band.setShare(t, 1);
        band.postBand(t);
        p.raiders = 240;
      } else if (/^battle\d+(c\d+)?$/.test(name)) {
        // battle<N>: the defence as crowd-frame stages it, a real melee at the camp: 160 tree children round the camp
        // (half follow Odin; battle<N>c<C> stages C of them), raiders of the stream's mix sent in by the first way in for thirty seconds of the world
        // until N stand afield, then Odin among them. Raiders can be felled; the top-up sends more as they fall.
        const { campAt } = p.settlement();
        const mix = [R.Swarmer, R.Grunt, R.Swarmer, R.Brute, R.Swarmer, R.Grunt, R.Spitter, R.Swarmer];
        const kindsOf = ['warrior', 'warrior', 'archer', 'worker', 'warrior', 'mage', 'worker', 'archer'];
        const many = +(/c(\d+)$/.exec(name)?.[1] ?? 160);
        for (let i = 0; i < many; ++i) {
          const spread = 2 + 0.45 * Math.sqrt(i);
          sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable({ x: campAt.x + Math.cos(i * 2.4) * spread, y: campAt.y + Math.sin(i * 2.4) * spread }), kindsOf[i % kindsOf.length]);
        }
        band.setShare(t, 0.5);
        o.position = t.grid.nearestWalkable({ x: campAt.x, y: campAt.y + 1 });
        o.path = [];
        p.gateIndex = gates.gateOrder(t)[0];
        const want = +/^battle(\d+)/.exec(name)[1];
        let group = 0;
        const keepUp = () => {
          for (const u of t.folk) {
            if (u.health < 0.5) u.health = 1;
            u.downedAt = -1;
          }
        };
        for (let i = 0; i < 1800; ++i) {
          if (i % 15 === 0) {
            const afield = t.beasts.filter((m) => m.raider && m.health > 0).length;
            if (afield < want) monsters.sendRanks(t, p.gateIndex, Array.from({ length: Math.min(8, want - afield) }, (_, k) => mix[(group + k) % mix.length]));
            ++group;
          }
          keepUp();
          t.advance(1 / 60);
        }
        const close = t.beasts.filter((b) => b.health > 0 && Math.hypot(b.position.x - campAt.x, b.position.y - campAt.y) < 20);
        if (close.length) {
          o.position = t.grid.nearestWalkable({ x: close.reduce((a, b) => a + b.position.x, 0) / close.length, y: close.reduce((a, b) => a + b.position.y, 0) / close.length });
          o.path = [];
        }
        for (let i = 0; i < 300; ++i) {
          keepUp();
          t.advance(1 / 60);
        }
        // The kills of the half minute taught Odin levels: none waits as a choice, or the cards would stop the world.
        o.level = 1 + t.told.filter((k) => k.startsWith('perk:')).length;
        o.experience = 0;
        p.raiders = want;
        p.battle = true;
      } else {
        p.settlement();
        // fight<N>: any number of raiders (fight240, fight300, fight360...).
        const at = p.fight(melee?.raiders ?? +(/^fight(\d+)$/.exec(name)?.[1] ?? 240));
        p.children(melee?.children ?? 160, at, 0.6, 5);
        band.setShare(t, 1);
      }
      for (const u of t.folk) p.keep.push([u, u.health]);
      ++t.changes;
      game().paused = false;
      if (p.raiders && !p.battle) p.send(p.raiders);
    },
    upkeep(frame) {
      // No level is gained but the one the level-up scene gives: the cards would stop the world.
      if (!p.levels) odin().experience = 0;
      for (const [u, health] of p.keep) if (u.health < health && u.health > 0) u.health = health;
      // A group of up to 24 every tenth of a second's worth of frames, as a stream sends them.
      if (p.raiders && frame % 10 === 0 && p.topUp !== false) {
        let alive = 0;
        for (const m of town().beasts) if (m.health > 0 && !m.insideLair && m.animal === null) ++alive;
        // At a higher speed they fall faster, and come faster.
        if (alive < p.raiders) p.send(Math.min(24 * Math.max(1, game().speed), p.raiders - alive));
      }
      if (p.zoom) game().camera.zoom = p.zoom;
    },
    wrap(target, method, name, counter) {
      const original = target[method];
      let depth = 0;
      target[method] = function (...a) {
        if (counter) p.parts[counter] = (p.parts[counter] ?? 0) + 1;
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
        }
      };
      return () => (target[method] = original);
    },
    /** Counts calls into ThorVG that make it prepare a paint again. */
    countCalls() {
      const tvg = host.tvg;
      const count = (cls, method, name) => {
        const proto = tvg[cls].prototype,
          original = proto[method];
        if (!original || original.counted) return;
        const wrapped = function (...a) {
          p.parts[name] = (p.parts[name] ?? 0) + 1;
          return original.apply(this, a);
        };
        wrapped.counted = true;
        proto[method] = wrapped;
      };
      count('Shape', 'appendPath', 'n paths sent');
      count('Shape', 'fill', 'n fills sent');
      count('Shape', 'stroke', 'n strokes sent');
      for (const cls of ['Shape', 'Scene', 'Picture', 'Text']) {
        count(cls, 'transform', 'n transforms sent');
        count(cls, 'opacity', 'n opacities sent');
      }
      count('Scene', 'add', 'n scene adds');
      count('Scene', 'clear', 'n scene clears');
      count('Scene', 'remove', 'n scene removes');
    },
    instrument() {
      const g = game(),
        r = g.renderer;
      p.parts = {};
      p.wrap(g.town, 'advance', 'tick');
      p.wrap(g.town, 'tick', 'tick inner', 'n ticks');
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
      p.wrap(g, 'hud', 'hud');
      p.wrap(g.context, 'end', 'hud end');
      p.wrap(goldfantasy.app, 'render', 'app render');
      p.wrap(goldfantasy.app, 'presented', 'picking');
      const canvases = [host.world, host.hud].filter(Boolean);
      p.wrap(host.world.canvas, 'update', 'tvg update');
      p.wrap(host.world.canvas, 'render', 'tvg render');
      if (host.hud?.canvas) {
        p.wrap(host.hud.canvas, 'update', 'tvg hud update');
        p.wrap(host.hud.canvas, 'render', 'tvg hud render');
      }
      p.gls = canvases.map((s) => s.element.getContext('webgl2')).filter(Boolean);
      p.countCalls();
    },
    rerender() {
      // A reload replaces the town and maybe the renderer: wrap what is new.
      const g = game();
      if (p.wrappedTown !== g.town) {
        p.wrappedTown = g.town;
        p.wrap(g.town, 'advance', 'tick');
        p.wrap(g.town, 'tick', 'tick inner', 'n ticks');
      }
    },
    frame(i, dt) {
      p.upkeep(i);
      p.parts = {};
      const from = performance.now();
      host.render((p.clock += dt));
      const drawn = performance.now();
      for (const gl of p.gls) gl.finish();
      const done = performance.now();
      p.parts['gpu wait'] = done - drawn;
      p.parts.frame = done - from;
      return p.parts;
    },
    frameNo: 0,
    run(n, dt = p.frameSeconds ?? 1 / 60) {
      const out = [];
      for (let i = 0; i < n; ++i) out.push(p.frame(p.frameNo++, dt));
      return out;
    },
    /** The real frame loop for `n` frames: intervals, parts, ticks, long tasks. */
    async live(n) {
      const records = [];
      const longs = [];
      const observer = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) longs.push(e.duration);
      });
      try {
        observer.observe({ type: 'longtask', buffered: false });
      } catch {}
      const render = host.render.bind(host);
      let last = -1;
      await new Promise((done) => {
        host.render = (seconds) => {
          p.upkeep(p.frameNo++);
          p.parts = {};
          const from = performance.now();
          render(seconds);
          p.parts.work = performance.now() - from;
          if (last >= 0) p.parts.frame = from - last;
          last = from;
          if (p.parts.frame !== undefined) records.push(p.parts);
          if (records.length >= n) {
            host.stop();
            host.render = render;
            done();
          }
        };
        host.start();
      });
      observer.disconnect();
      return { records, longs };
    },
    /** Shapes and scenes shown in the world, by the kind of thing they belong to. */
    census() {
      const r = game().renderer,
        kindOf = new Map();
      for (const [, v] of r.beasts) kindOf.set(v.paint, 'monster');
      for (const [, v] of r.figures ?? []) kindOf.set(v.paint, 'figure');
      for (const [, v] of r.sprouts ?? []) kindOf.set(v.paint, 'sprout');
      const out = {};
      const walk = (node, kind) => {
        if (!node.alpha) return;
        kind = kindOf.get(node) ?? kind;
        const key = node.children ? `${kind} scenes` : `${kind} shapes`;
        out[key] = (out[key] ?? 0) + 1;
        if (node.children) for (const c of node.children) walk(c, kind);
      };
      walk(r.root, 'world');
      const hud = g().context.scene?.();
      function g() {
        return game();
      }
      if (hud) walk(hud, 'hud');
      out.retained = r.adapter.retainedPaintCount;
      return out;
    },
    count() {
      const t = town();
      const visible = new Set();
      const renderer = game().renderer;
      for (const paint of renderer.objects.children) {
        visible.add(paint);
        if (paint.members) for (const member of paint.members) visible.add(member.paint);
      }
      return {
        outlook: p.roundOutlook?.(),
        units: t.folk.filter((u) => u.race === person.Race.TreeBorn && u.health > 0).length,
        monsters: t.beasts.filter((m) => m.health > 0 && !m.insideLair && m.animal === null).length,
        visibleUnits: t.folk.filter(u => u.race === person.Race.TreeBorn && u.health > 0 && visible.has(renderer.sprouts.get(u.id)?.paint)).length,
        visibleMonsters: t.beasts.filter(m => m.health > 0 && !m.insideLair && m.animal === null && visible.has(renderer.beasts.get(m.id)?.paint)).length,
        recentBlows: t.blows.length,
        zoom: +game().camera.zoom.toFixed(3),
        paused: game().paused,
        speed: game().speed,
        hour: +(town().dayFraction() * 24).toFixed(2),
        why: JSON.stringify({ level: odin().level, perks: town().told.filter((k) => k.startsWith('perk:')).length, auto: game().combatHud?.autoPause ?? null, cards: game().perkCards?.phase ?? game().cards?.phase ?? null }),
        census: p.census(),
        particles: window.particleTally?.(game().renderer),
        // A probe's own counters, when it keeps any (`window.probeCounts`).
        probe: window.shadowCount ? JSON.parse(JSON.stringify(window.shadowCount)) : undefined,
      };
    },
    levelUp() {
      const o = odin();
      levelUp.gainExperience(town(), o, o.experienceToNextLevel() - o.experience + 1, true);
    },
  });
  return { usual: p.usualZoom, wide: state.GameAppState.minZoom, close: state.GameAppState.maxZoom };
}

const percentile = (values, q) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
function summarise(records) {
  const names = [...new Set(records.flatMap((r) => Object.keys(r)))];
  const summary = {};
  for (const name of names) {
    const v = records.map((r) => r[name] ?? 0);
    summary[name] = {
      median: +percentile(v, 0.5).toFixed(2),
      p95: +percentile(v, 0.95).toFixed(2),
      p99: +percentile(v, 0.99).toFixed(2),
      max: +Math.max(...v).toFixed(2),
      mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2),
    };
  }
  const frames = records.map((r) => r.frame ?? 0);
  summary.over33 = frames.filter((v) => v > 33.3).length;
  summary.over16 = frames.filter((v) => v > 16.7).length;
  summary.n = records.length;
  summary.worst = records
    .map((r, i) => ({ i, ...Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('n ')).map(([k, v]) => [k, +v.toFixed(1)])) }))
    .sort((a, b) => (b.frame ?? 0) - (a.frame ?? 0))
    .slice(0, 3);
  return summary;
}

let browser;
const servers = await Promise.all(
  roots.map((r) =>
    createServer({
      root: r,
      configFile: resolve(r, 'vite.config.ts'),
      cacheDir: resolve(r, '.vite-perf'),
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
    }),
  ),
);

async function open(context, port, view, skills = null) {
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 200)));
  await page.addInitScript(() => {
    try {
      localStorage.setItem('midgard.guide', JSON.stringify({ focus: false, cards: false }));
    } catch {}
  });
  if (skills !== null)
    await page.addInitScript((on) => {
      try {
        // Merging off, so the scene keeps its 160 tree children.
        localStorage.setItem('midgard.experiments', JSON.stringify({ odinSkills: on, merge: false }));
      } catch {}
    }, Number(skills) > 0);
  await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=${seed}${process.env.PERF_QUERY ?? ""}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.walkClock = 100;
  });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.walkClock += 0.16)); }, n);
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  if (view === 'phone') await page.touchscreen.tap(start.x + start.w / 2, start.y + start.h / 2);
  else await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await frames(40);
  if (view !== 'phone') await page.mouse.move(views[view].viewport.width - 60, 120);
  return page;
}

async function runScene(page, context, sceneName, view, zoomName, speed, side = "", skills = null) {
  // `--skills` sets Odin's skills for this side and keeps the staged tree children unmerged.
  const sideSwitches = { ...switches, ...(skills === null ? {} : { odinSkills: Number(skills) > 0, merge: false }) };
  const counts = /^melee(\d+)(?:c(\d+))?$/.exec(sceneName);
  const melee = counts ? { raiders: Number(counts[1]), children: Number(counts[2] ?? 160) } : null;
  if (melee) sideSwitches.merge = false;
  await page.evaluate(async ({ tiers, switches }) => {
    window.stageTiers = tiers;
    const exp = await import('/packages/engine/src/experiments.ts');
    exp.setExperiments({ ...exp.experimentDefaults(), ...switches });
  }, { tiers, switches: sideSwitches });
  const zooms = await page.evaluate(install, seed);
  const zoom = zoomName === 'mid' ? 5 : zooms[zoomName];
  const area = skills !== null ? await page.evaluate(async () => {
    const m = await import('/packages/engine/src/play-area.ts');
    const a = m.playArea(goldfantasy.app.gameSession.game.town.world);
    return { way: a.way, entries: a.entries.map((e) => ({ gate: e.gate })) };
  }) : null;
  await page.evaluate(async ([name, zoom, day, level, withSkills, area, melee, hz, beginDay]) => {
    if (day) goldfantasy.app.gameSession.game.town.told.push(`round:${day}`);
    perf.clock = window.walkClock;
    perf.zoom = zoom;
    perf.stage(name === 'levelup' || name === 'load' ? 'fight240' : name, melee);
    const t = goldfantasy.app.gameSession.game.town;
    if (melee && level > 0) {
      const [{ odinSkillRows }, { retiredSkills }] = await Promise.all([
        import('/packages/engine/src/odin-skill-rows.ts'), import('/packages/engine/src/odin-perks.ts'),
      ]);
      for (const [id, , , cap] of odinSkillRows) if (!retiredSkills.includes(id))
        for (let i = 0; i < Math.min(level, cap); i++) t.told.push(`perk:${id}`);
    } else for (const id of ['spear', 'roots', 'call', 'mend'])
      for (let i = 0; i < level; ++i) t.told.push(`perk:odinskill:${id}`);
    // With `--skills` (either side) the fight is moved inside the living shore by its way in, where Odin's side sees
    // it (`known` in `nearby-units.ts`): Odin at its middle, his children round him, the raiders before them toward the
    // way in, so the skills have something to cast at. Both sides are staged alike.
    if (melee) perf.melee();
    else if (withSkills) {
      const o = t.folk.find((p) => p.race !== 3), kids = t.folk.filter((p) => p !== o && p.health > 0),
        foes = t.beasts.filter((m) => m.health > 0 && m.animal === null && !m.insideLair),
        gate = area.entries[area.way ?? 0]?.gate ?? area.entries[0].gate, camp = t.world.camp(),
        len = Math.max(1e-6, Math.hypot(camp.x - gate.x, camp.y - gate.y)), dx = (camp.x - gate.x) / len, dy = (camp.y - gate.y) / len,
        mid = t.grid.nearestWalkable({ x: gate.x + dx * 6, y: gate.y + dy * 6 }),
        disc = (c, i, r) => t.grid.nearestWalkable({ x: c.x + Math.cos(i * 2.39996) * r * Math.sqrt((i + 0.5) / 200), y: c.y + Math.sin(i * 2.39996) * r * Math.sqrt((i + 0.5) / 200) });
      o.position = mid;
      o.path = [];
      kids.forEach((p, i) => { p.position = disc({ x: mid.x + dx * 1.5, y: mid.y + dy * 1.5 }, i, 4); p.path = []; });
      foes.forEach((m, i) => { m.position = disc({ x: mid.x - dx * 3, y: mid.y - dy * 3 }, i, 6); m.home = { ...m.position }; m.path = []; });
      ++t.changes;
    }
    if (beginDay) {
      const [{ callRound, roundOutlook }, { setInvasionDials }] = await Promise.all([
        import('/packages/engine/src/raid-rounds.ts'), import('/packages/engine/src/raid-progression.ts'),
      ]);
      setInvasionDials({ stream: true });
      if (!callRound(t) || roundOutlook(t)?.phase !== 'round') throw Error('The staged battle did not start.');
      perf.roundOutlook = () => roundOutlook(t);
    }
    perf.frameSeconds = 1 / hz;
    perf.instrument();
  }, [sceneName, zoom, day, Number(skills ?? 0), skills !== null, area, melee, hz, beginDay]);
  if (sceneName === 'walk') await page.keyboard.down('ArrowRight');
  // `--probe FILE`: a module of the study's own, run in the page once the scene is staged (counters of one's own).
  if (arg('probe', null)) await page.evaluate(async (code) => { await eval(code); }, (await import('node:fs')).readFileSync(arg('probe'), 'utf8'));
  // Settle: the crowd meets, paints are made, the first kills fall.
  await page.evaluate(async (dt) => {
    for (let i = 0; i < 150; i += 2) {
      perf.run(2, dt);
      // Let the same asynchronous picture preparations arrive as during normal play.
      await new Promise(done => setTimeout(done, 0));
    }
  }, speed > 0 ? 1 / 60 : 0);
  await page.evaluate((speed) => { goldfantasy.app.gameSession.game.speed = speed; }, speed);
  if (sceneName === 'build') {
    await page.keyboard.press('b');
    await page.evaluate(() => perf.run(30));
  }
  let mark = null;
  if (sceneName === 'levelup') await page.evaluate(() => { perf.levels = true; perf.levelUp(); });
  if (sceneName === 'load')
    mark = await page.evaluate(async () => {
      const app = goldfantasy.app,
        session = app.gameSession,
        { encodeTown } = await import('/packages/engine/src/save-game.ts');
      const from = performance.now();
      session.services.files.stage('/saves/perf.goldfantasy', encodeTown(session.game.state()));
      const saved = performance.now() - from;
      const loaded = session.command('session.load', '/saves/perf.goldfantasy');
      const read = performance.now() - from - saved;
      perf.rerender();
      perf.keep = [];
      return { loaded, save: +saved.toFixed(1), load: +read.toFixed(1) };
    });
  const before = await page.evaluate(() => perf.count());
  if (melee) before.graphics = await page.evaluate(() => {
    const gl = perf.gls[0], info = gl.getExtension('WEBGL_debug_renderer_info');
    return { backend: goldfantasy.host.world.canvas.renderer, gpu: gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) };
  });
  let cdp;
  const tracing = live;
  void tracing;
  if (profileScene === sceneName) {
    cdp = await context.newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await cdp.send('Profiler.start');
  }
  const records = [];
  const n = sceneName === 'load' ? 180 : count;
  // `--spikes`: profile only the frames that top the raiders up (every 10th), where the bursts are.
  if (arg('spikes', null) && profileScene === sceneName) {
    await cdp.send('Profiler.stop');
    const profiles = [];
    for (let k = 0; k < n; ++k) {
      const due = (await page.evaluate(() => perf.frameNo)) % 10 === 0;
      if (due) await cdp.send('Profiler.start');
      records.push(...(await page.evaluate(() => perf.run(1))));
      if (due) profiles.push((await cdp.send('Profiler.stop')).profile);
    }
    const file = resolve(outDir, `spikes-${sceneName}-${side}.txt`);
    await writeFile(file, profiles.map((pr) => profileText(pr, 1)).join('\n=====\n'));
    console.log('  spikes', file);
    cdp = null;
  }
  const struck = new Set();
  const skillHits = () => page.evaluate(() => {
    const t = goldfantasy.app.gameSession.game.town, o = t.folk.find((p) => p.race !== 3);
    return t.blows.filter((b) => b.ranged && !b.onPerson && b.attacker === o?.id).map((b) => b.serial);
  });
  for (let k = records.length; k < n; k += 60) {
    records.push(...(await page.evaluate((m) => perf.run(m), Math.min(60, n - k))));
    if (skills !== null) for (const serial of await skillHits()) struck.add(serial);
    if (sceneName === 'levelup' && k === 60) await page.keyboard.press('1');
  }
  const driven = summarise(records);
  // `--alloc SCENE`: where the frames allocate (sampled), over 120 more frames.
  if (arg('alloc', null) === sceneName) {
    const heap = await context.newCDPSession(page);
    await heap.send('HeapProfiler.enable');
    await heap.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    await page.evaluate(() => perf.run(120));
    const { profile: sampled } = await heap.send('HeapProfiler.stopSampling');
    const self = new Map(), total = new Map();
    const walk = (node, stack) => {
      const f = node.callFrame, label = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`;
      self.set(label, (self.get(label) ?? 0) + node.selfSize);
      const here = [...stack, label];
      for (const k of new Set(here)) total.set(k, (total.get(k) ?? 0) + node.selfSize);
      for (const c of node.children) walk(c, here);
    };
    walk(sampled.head, []);
    const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k, v]) => `${(v / 120 / 1024).toFixed(1).padStart(8)} KB/frame  ${k}`).join('\n');
    await writeFile(resolve(outDir, `alloc-${sceneName}-${side}.txt`), `self\n${top(self)}\n\ntotal\n${top(total)}\n`);
  }
  const after = await page.evaluate(() => perf.count());
  // What the skills struck in the scene: Odin's ranged blows (his own thrust is not ranged), counted once each.
  if (skills !== null) after.casts = struck.size;
  let profile = null;
  if (cdp) profile = (await cdp.send('Profiler.stop')).profile;
  let liveResult = null;
  if (tracing && sceneName !== 'load' && sceneName !== 'levelup') {
    const trace = await context.newCDPSession(page);
    const events = [];
    trace.on('Tracing.dataCollected', (e) => events.push(...e.value));
    const finished = new Promise((r) => trace.once('Tracing.tracingComplete', r));
    await trace.send('Tracing.start', { categories: 'devtools.timeline,v8,disabled-by-default-v8.gc', transferMode: 'ReportEvents' });
    const { records: lr, longs } = await page.evaluate((m) => perf.live(m), count);
    await trace.send('Tracing.end');
    await finished;
    const gcs = events.filter((e) => /^(MinorGC|MajorGC|V8\.GC_SCAVENGER|V8\.GC_MARK_COMPACTOR)$/.test(e.name) && e.ph === 'X');
    const gcTimes = events.filter((e) => (e.name === 'MinorGC' || e.name === 'MajorGC') && e.ph === 'X').map((e) => e.dur / 1000);
    liveResult = {
      ...summarise(lr),
      longTasks: { count: longs.length, max: +Math.max(0, ...longs).toFixed(1) },
      gc: {
        count: gcTimes.length,
        total: +gcTimes.reduce((a, b) => a + b, 0).toFixed(1),
        max: +Math.max(0, ...gcTimes).toFixed(1),
        major: events.filter((e) => e.name === 'MajorGC' && e.ph === 'X').length,
        any: gcs.length,
      },
    };
    if (melee) {
      const { units, monsters, visibleUnits, visibleMonsters } = await page.evaluate(() => perf.count());
      liveResult.population = { units, monsters, visibleUnits, visibleMonsters };
    }
  }
  if (shots) {
    await mkdir(shots, { recursive: true });
    await page.screenshot({ path: resolve(shots, `${sceneName}-${view}-${zoomName}-s${speed}-${side}.png`) });
  }
  if (sceneName === 'walk') await page.keyboard.up('ArrowRight');
  return { before, after, mark, drivenHz: hz, beginDay, driven, live: liveResult, profile };
}

function profileText(profile, frames) {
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
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / frames).toFixed(3).padStart(7)} ms/frame  ${k}`);
  return `self\n${top(self, 80).join('\n')}\n\ntotal\n${top(total, 300).join('\n')}\n`;
}

const results = Object.fromEntries(sides.map((s) => [s, {}]));
try {
  // Vite's listen() puts its default port in place of zero: the OS chooses one instead.
  for (const s of servers) await listenLocal(s);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const view of viewNames)
    for (const sceneName of sceneNames)
      for (const zoomName of zoomNames)
        for (const speed of speeds) {
          const label = `${sceneName}/${view}/${zoomName}/s${speed}`;
          // Reverse the pair on alternate trials to distribute warm-up and changes in workstation load.
          for (let turn = 0; turn < repeat; ++turn)
          for (const k of (turn % 2 ? [...sides.keys()].reverse() : sides.keys())) {
            const context = await browser.newContext(views[view]);
            try {
              const skills = skillsBy ? skillsBy[Math.min(k, skillsBy.length - 1)] : null;
              const page = await open(context, servers[k].httpServer.address().port, view, skills);
              const r = await runScene(page, context, sceneName, view, zoomName, speed, sides[k], skills);
              if (r.profile) {
                const file = resolve(outDir, `profile-${sceneName}-${sides[k]}.txt`);
                await mkdir(outDir, { recursive: true });
                await writeFile(file, profileText(r.profile, r.driven.n));
                console.log('  profile', file);
                delete r.profile;
              }
              results[sides[k]][turn ? `${label}#${turn}` : label] = r;
              const d = r.driven,
                l = r.live;
              console.log(
                `== ${label}${turn ? `#${turn}` : ''} [${sides[k]}] units ${r.before.units} monsters ${r.before.monsters}->${r.after.monsters} zoom ${r.before.zoom}` +
                  (r.after.casts !== undefined ? ` skill hits ${r.after.casts}` : '') + ` | driven median ${d.frame.median} p95 ${d.frame.p95} p99 ${d.frame.p99} max ${d.frame.max} over33 ${d.over33}` +
                  (l ? ` | live median ${l.frame.median} p95 ${l.frame.p95} p99 ${l.frame.p99} max ${l.frame.max} over33 ${l.over33} ticks/frame ${l['n ticks']?.mean} long ${l.longTasks.count}/${l.longTasks.max} gc ${l.gc.count}/${l.gc.total}ms max ${l.gc.max}` : ''),
              );
              console.log("   census", JSON.stringify(r.after.census), "paused", r.before.paused, r.after.paused, r.before.why, r.before.speed, r.before.hour, JSON.stringify(r.mark), r.after.probe ? `probe ${JSON.stringify(r.after.probe)} before ${JSON.stringify(r.before.probe)}` : '');
              for (const [name, v] of Object.entries(d))
                if (v && typeof v === 'object' && 'median' in v && name !== 'frame')
                  console.log(`   ${name.padEnd(20)} ${String(v.median).padStart(8)} ${String(v.p95).padStart(8)} ${String(v.max).padStart(8)}`);
              for (const w of d.worst) console.log('   worst', JSON.stringify(w));
            } catch (e) {
              console.log(`== ${label}#${turn} [${sides[k]}] failed: ${e.message.split('\n')[0]}`);
            } finally {
              await context.close();
            }
          }
          if (arg('json', null)) await writeFile(arg('json'), JSON.stringify(results, null, 1));
        }
} finally {
  await browser?.close();
  for (const s of servers) await s.close();
}
