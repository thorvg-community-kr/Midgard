// What a frame costs with the largest fight in view: the real app at 1440x900 on the real GPU, the widest desktop
// zoom, Odin's settlement with 160 tree children (the band at half) and raiders of the stream sent in until the count
// stands afield, the camera on the camp. Frames are driven one by one (as `studies/asset-budget/census.browser.mjs`
// does) and timed by part: the tick, the world's update, ThorVG's prepare and draw, and the wait for the GPU.
//   node studies/defence/crowd-frame.browser.mjs [--roots A,B] [--raiders 240] [--frames 60] [--batches 4] [--mortal]
// With `--mortal` the raiders can be felled and are sent again as they fall, so kills land through the frames: it also
// prints the kills a second, the particles alive (all, and the mana motes of kills), and how many the budget dropped.
// With two roots their batches alternate in one browser, so the load of the machine falls on both alike; the best
// batch mean of each is kept. `live` frames tick the world, `still` frames only draw it, `no dim` is a live frame with
// what stands beyond the rim left undimmed. Also prints how many raiders stand beyond the rim in view, and what telling
// their dim costs a frame (`beyondStep` for each of them, timed apart).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const roots = arg('roots', '.').split(',').map((r) => resolve(r)),
  raiders = Number(arg('raiders', 240)),
  perBatch = Number(arg('frames', 60)),
  batches = Number(arg('batches', 4)),
  mortal = process.argv.includes('--mortal'),
  W = 1440,
  H = 900,
  flags = ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'];

/** In the page: the crowd staged on the running game, then the frame timer. */
async function stage({ raiders, W, H, mortal }) {
  const [geometry, catalog, models, sprouts, band, gates, monsters, raids, ranks, area, beyond, appState] = await Promise.all([
    import('/packages/engine/src/geometry.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/packages/engine/src/town-models.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/gate-progression.ts'),
    import('/packages/engine/src/town-monsters.ts'),
    import('/packages/engine/src/raid-progression.ts'),
    import('/packages/engine/src/combat-events.ts'),
    // Neither is in the game before the change of frame.
    import('/packages/engine/src/play-area.ts').catch(() => null),
    import('/packages/native-renderer/src/land-beyond.ts').catch(() => null),
    import('/apps/web/src/native/game-app-state.ts'),
  ]);
  const [motion, particles] = await Promise.all([
    import('/packages/native-renderer/src/particles/particle-motion.ts'),
    import('/packages/native-renderer/src/particles/particle-system.ts'),
  ]);
  const moteId = motion.compile('mana-mote').base;
  const S = catalog.Structure,
    R = ranks.MonsterRank,
    host = goldfantasy.host,
    game = goldfantasy.app.gameSession.game,
    town = game.town,
    odin = town.folk[0],
    camp = town.world.camp(),
    at = (dx, dy) => town.grid.nearestWalkable({ x: camp.x + dx, y: camp.y + dy });
  raids.setInvasionDials({ stream: false });
  town.told.push('perk:set:homes', 'perk:type:warrior', 'perk:type:archer', 'perk:type:mage', 'perk:type:breaker');
  const raise = (kind, where) => {
    const b = new models.Building(town.nextId++, kind, where, 0, 0);
    b.village = 0;
    b.progress = 1;
    town.placed.push(b);
  };
  if (!town.placed.some((b) => b.kind === S.Camp)) {
    raise(S.Camp, at(3, 0));
    town.foundSettlement(0);
  }
  raise(S.Campfire, at(0, 3));
  for (const [dx, dy] of [[6, 4], [-4, 4], [7, -3], [-3, -4]]) raise(S.Tent, at(dx, dy));
  ++town.changes;
  const kinds = ['warrior', 'warrior', 'archer', 'worker', 'breaker', 'mage', 'worker', 'archer'],
    mix = [R.Swarmer, R.Grunt, R.Swarmer, R.Brute, R.Swarmer, R.Grunt, R.Spitter, R.Swarmer];
  for (let i = 0; i < 160; ++i) {
    const spread = 2 + 0.45 * Math.sqrt(i);
    sprouts.makeSprout(town, sprouts.TreeSpecies.GreenFir, at(Math.cos(i * 2.4) * spread, Math.sin(i * 2.4) * spread), kinds[i % kinds.length]);
  }
  band.setShare(town, 0.5);
  odin.position = at(0, 1);
  odin.path = [];
  const gate = gates.gateOrder(town)[0];
  // Before the change the stream came out of the first cave: it must be open to send.
  const site = town.world.dungeons()[gate];
  if (site) site.discovered = true;
  if (town.open) town.open[gate] = 1;
  // The fight lasts: raiders cannot be felled, Odin's side is kept on its feet.
  const keep = () => {
    for (const p of town.folk) {
      if (p.health < 0.5) p.health = 1;
      p.downedAt = -1;
    }
  };
  let group = 0;
  const send = () => {
    const afield = town.beasts.filter((m) => m.raider && m.health > 0).length;
    if (afield >= raiders) return;
    const sent = monsters.sendRanks(town, gate, Array.from({ length: Math.min(8, raiders - afield) }, (_, k) => mix[(group + k) % mix.length]));
    ++group;
    ++town.raidCount;
    if (!mortal) for (const m of sent) m.health = m.vigor = 1e6;
  };
  // Thirty seconds of the world without drawing: the groups come in and the fight is joined.
  for (let i = 0; i < 1800; ++i) {
    if (i % 15 === 0) send();
    keep();
    town.advance(1 / 60);
  }
  // Odin, and so the view, among the raiders: the middle of those within twenty tiles of the camp.
  const close = town.beasts.filter((b) => b.health > 0 && Math.hypot(b.position.x - camp.x, b.position.y - camp.y) < 20);
  if (close.length) {
    odin.position = town.grid.nearestWalkable({
      x: close.reduce((sum, b) => sum + b.position.x, 0) / close.length,
      y: close.reduce((sum, b) => sum + b.position.y, 0) / close.length,
    });
    odin.path = [];
  }
  for (let i = 0; i < 300; ++i) {
    keep();
    town.advance(1 / 60);
  }
  const advance = town.advance.bind(town);
  const zoom = appState.GameAppState.minZoom;
  const t = (window.timer = {
    // On from the clock the start was drawn at: a frame stamped earlier is not drawn at all.
    clock: window.walkClock ?? 100,
    parts: {},
    wrap(target, method, name) {
      const original = target[method];
      target[method] = function (...a) {
        const from = performance.now();
        try {
          return original.apply(this, a);
        } finally {
          t.parts[name] = (t.parts[name] ?? 0) + performance.now() - from;
        }
      };
    },
    frames: 0,
    frame() {
      keep();
      if (mortal && ++t.frames % 15 === 0) send();
      const slain = town.chronicle.monstersSlain,
        system = particles.liveParticles(game.renderer),
        dropped = system?.dropped ?? 0;
      game.camera.zoom = zoom;
      if (game.combatHud) game.combatHud.autoPause = null;
      t.parts = {};
      const from = performance.now();
      host.render((t.clock += 1 / 60));
      const drawn = performance.now();
      t.gl?.finish();
      t.parts['gpu wait'] = performance.now() - drawn;
      t.parts.frame = performance.now() - from;
      if (mortal) {
        t.parts.kills = town.chronicle.monstersSlain - slain;
        t.parts.alive = system?.live ?? 0;
        t.parts.motes = system?.perRecipe[moteId] ?? 0;
        t.parts.dropped = (system?.dropped ?? 0) - dropped;
      }
      return t.parts;
    },
    run(n, mode) {
      game.paused = mode === 'still';
      const r = game.renderer;
      if (mode === 'no dim') r.beyondCamp = null;
      else if (r.beyondCamp === null && area?.bounded(town)) r.beyondCamp = town.map().camp();
      // Settle a few frames after a change of mode.
      for (let i = 0; i < 10; ++i) t.frame();
      const out = [];
      for (let i = 0; i < n; ++i) out.push(t.frame());
      return out;
    },
    /** Raiders in view and beyond the rim, and what telling the dim of each of them costs. */
    beyondCost() {
      const view = game.renderer,
        map = town.map(),
        across = W / 2 / game.camera.zoom / geometry.tileHalfWidth,
        down = H / 2 / game.camera.zoom / geometry.tileHalfHeight,
        // Round where Odin is drawn, which the view follows: the iso view's half width and height in tiles.
        inView = town.beasts.filter((m) => {
          const dx = m.position.x - odin.position.x, dy = m.position.y - odin.position.y;
          return m.health > 0 && Math.abs(dx - dy) <= across && Math.abs(dx + dy) <= down;
        }),
        beyondNow = area?.bounded(town) ? inView.filter((m) => beyond.beyondStep(map, camp, m.position) > 0).length : 0;
      const reps = 2000,
        from = performance.now();
      let sum = 0;
      if (beyond) for (let k = 0; k < reps; ++k) for (const m of inView) sum += beyond.beyondStep(map, camp, m.position);
      return { inView: inView.length, beyond: beyondNow, msPerFrame: (performance.now() - from) / reps, sum, dimmed: !!view.beyondCamp };
    },
  });
  t.wrap(town, 'advance', 'tick');
  t.wrap(game.renderer, 'update', 'world update');
  t.wrap(host.canvas, 'update', 'tvg update');
  t.wrap(host.canvas, 'render', 'tvg render');
  const m = globalThis.__ThorVGModule;
  t.gl = typeof m?.ctx?.finish === 'function' ? m.ctx : null;
  void advance;
  const near = town.beasts.filter((b) => b.health > 0 && Math.hypot(b.position.x - camp.x, b.position.y - camp.y) < 14).length;
  return { afield: town.beasts.filter((b) => b.raider && b.health > 0).length, near, kids: town.folk.length - 1, zoom, gl: !!t.gl, odin: odin.position, camp };
}

let browser;
const servers = [],
  caches = [];
try {
  for (const root of roots) {
    // The game's own config less its plugin, which may rebuild the audio mixer inside the checkout: nothing is written.
    const server = await createServer({
      root,
      configFile: false,
      optimizeDeps: { exclude: ['@thorvg/webcanvas'] },
      // A cache of its own a root, out of the checkouts: two roots may share node_modules.
      cacheDir: caches[caches.push(mkdtempSync(join(tmpdir(), 'crowd-frame-'))) - 1],
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
    });
    await listenLocal(server);
    servers.push(server);
  }
  browser = await chromium.launch({ headless: true, args: flags });
  const pages = [];
  for (const server of servers) {
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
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
    // The guide's first cards are put away, as a player would.
    for (let i = 0; i < 8; ++i) {
      const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
      if (!ok) break;
      await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
      await frames(2);
    }
    await page.mouse.move(-10, -10);
    console.log(server.config.root, JSON.stringify(await page.evaluate(stage, { raiders, W, H, mortal })));
    await page.evaluate(() => timer.run(120, 'live'));
    if (arg('shot', null)) await page.screenshot({ path: resolve(arg('shot'), `crowd-${pages.length}.png`) });
    console.log('in view after settling', JSON.stringify(await page.evaluate(() => timer.beyondCost())));
    pages.push(page);
  }
  const modes = ['live', 'still', 'no dim'],
    best = pages.map(() => ({}));
  // Modes and roots in turn within each batch: the fight moves on, so no mode or root has a later stretch of it.
  for (let b = 0; b < batches; ++b)
    for (const mode of modes)
      for (let k = 0; k < pages.length; ++k) {
        const records = await pages[k].evaluate(({ n, mode }) => timer.run(n, mode), { n: perBatch, mode });
        const mean = {};
        for (const name of new Set(records.flatMap((x) => Object.keys(x)))) mean[name] = records.reduce((s, x) => s + (x[name] ?? 0), 0) / records.length;
        const worst = Math.max(...records.map((x) => x.frame));
        const keep = (best[k][mode] ??= { ...mean, worst, mostAlive: 0 });
        if (mortal) keep.mostAlive = Math.max(keep.mostAlive, ...records.map((x) => x.alive ?? 0));
        // Frame times keep the best batch; what the fight makes is the mean over the batches.
        const told = ['kills', 'alive', 'motes', 'dropped'];
        keep.batches = (keep.batches ?? 0) + 1;
        for (const name of Object.keys(mean))
          keep[name] = told.includes(name) ? (keep.batches === 1 ? mean[name] : keep[name] + (mean[name] - keep[name]) / keep.batches) : Math.min(keep[name], mean[name]);
        keep.worst = Math.min(keep.worst, worst);
      }
  for (let k = 0; k < pages.length; ++k) {
    await pages[k].evaluate(() => timer.run(5, 'live'));
    console.log(`\n${roots[k]}: the dim of raiders beyond the rim`, JSON.stringify(await pages[k].evaluate(() => timer.beyondCost())));
    for (const mode of modes) {
      const r = best[k][mode];
      console.log(
        `  ${mode.padEnd(7)} | frame ${r.frame.toFixed(2)} ms (slowest frame, best batch ${r.worst.toFixed(1)}) | ` +
          ['tick', 'world update', 'tvg update', 'tvg render', 'gpu wait'].map((n) => `${n} ${(r[n] ?? 0).toFixed(2)}`).join(' | '),
      );
      if (mortal && mode === 'live')
        console.log(`          kills ${(r.kills * 60).toFixed(1)}/s | particles alive ${r.alive.toFixed(0)} (most ${r.mostAlive}) | mana motes ${r.motes.toFixed(1)} | dropped ${(r.dropped * 60).toFixed(1)}/s`);
    }
  }
} finally {
  await browser?.close();
  for (const s of servers) await s.close();
  for (const dir of caches) rmSync(dir, { recursive: true, force: true });
}
