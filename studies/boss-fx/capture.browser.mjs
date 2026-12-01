// The bosses' effects drawn by the real renderer, across their life, for the gallery (`artifacts/refactor/boss-fx`):
// the slam's mark filling and its strike, the Rime giant's summons, the frost and fire bosses' chill and burn on the
// struck, Surtr's line of marks and its fire, a boss's fall; on grass and on snow, alone and in a crowd, by day and at
// night by a campfire. Each moment is shot at the usual zoom and close in, cut round the mark.
//   node studies/boss-fx/capture.browser.mjs [--root DIR] [--out DIR] [--tag before|after] [scene ...]
// Scenes: fragment, giant, frost, fire, surtr, crowd, night, fall.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  root = resolve(opt('root', '.')),
  tag = opt('tag', 'after'),
  out = resolve(opt('out', 'artifacts/refactor/boss-fx/shots'), tag),
  valued = new Set(['--root', '--out', '--tag']),
  only = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
await mkdir(out, { recursive: true });
const want = (name) => !only.length || only.includes(name);
const server = await createServer({
  root, configFile: resolve(root, 'vite.config.ts'), cacheDir: resolve(root, '.vite-bossfx'), logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;
const index = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  const open = async (steps = true) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // The campaign's steps bring their own sky (the frost's snow, Muspell's ash), so a boss of the first step on chosen
    // snow is staged with them off.
    await page.addInitScript((steps) => localStorage.setItem('midgard.experiments', JSON.stringify({ steps, bosses: true, odinSkills: false, merge: false, kindUpgrades: false })), steps);
    await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
    const frames = (n) => page.evaluate((n) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const t = (window.shotClock += 1 / 30); if (i >= n - 2) host.render(t); else app.render(host.width, host.height, t); } }, n);
    await frames(4);
    for (let i = 0; i < 60; i++) {
      const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
      if (r) { await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; }
      await frames(10);
    }
    for (let i = 0; i < 120 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) { await page.keyboard.press('Escape'); await frames(10); }
    await frames(30);
    await page.mouse.move(2, 450);
    await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game, t = g.town;
      (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ stream: false });
      t.beasts = [];
      window.mod = {
        person: await import('/packages/engine/src/person.ts'),
        ranks: await import('/packages/engine/src/combat-events.ts'),
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        steps: await import('/packages/engine/src/campaign-steps.ts'),
        boss: await import('/packages/engine/src/boss-raids.ts'),
        geo: await import('/packages/engine/src/geometry.ts'),
        climate: await import('/packages/engine/src/climate.ts'),
        catalog: await import('/packages/engine/src/building-catalog.ts'),
        odin: (await import('/packages/engine/src/odin-identity.ts')).odinOf(t),
        gate: await import('/packages/engine/src/gate-progression.ts'),
      };
      window.usualZoom = g.camera.zoom;
      window.day = (n) => { t.told = t.told.filter((e) => !/^round:/.test(e)); t.told.push('round:' + n); };
      window.chapterDay = (family) => family * mod.steps.stepRules.daysPerStep + 1;
      window.at = (base, dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
      window.foe = (rank, base, dx, dy) => {
        const m = new mod.person.Monster(t.nextMonster++, 0, at(base, dx, dy));
        m.raider = true; m.rank = mod.ranks.MonsterRank[rank]; m.health = m.vigor = 500; m.bornAt = -1; m.prey = -1;
        t.beasts.push(m);
        return m;
      };
      window.child = (base, dx, dy, kind = 'warrior') => { const p = mod.sprouts.makeSprout(t, 0, at(base, dx, dy), kind); p.path = []; p.health = 1e3; return p; };
      window.home = { ...mod.odin.position };
      window.snow = (on) => { t.weather().settle(on ? 1 : 0); t.weather().pose(on ? mod.climate.Weather.Snow : mod.climate.Weather.Clear, on ? 0.3 : 0, 0.15); };
      // The world stepped at sixty a second and drawn at every other step; nobody of Odin's falls, Odin stays put.
      window.step = (seconds) => {
        const { host, app } = goldfantasy, until = t.time + seconds;
        g.paused = false;
        let k = 0;
        while (t.time < until - 1e-6) {
          const was = t.time;
          mod.odin.health = Math.max(mod.odin.health, 0.95);
          mod.odin.path = [];
          for (const p of t.folk) if (p !== mod.odin && p.health > 0) p.health = Math.max(p.health, 1e3);
          t.advance(1 / 60);
          if (++k % 2 === 0) app.render(host.width, host.height, (window.shotClock += 1 / 30));
          if (t.time === was) break;
        }
        g.paused = true;
      };
      window.untilCue = (test, most = 12) => {
        const end = t.time + most;
        while (t.time < end) { step(1 / 60); if (test()) return true; }
        return false;
      };
      // Drawn at `zoom` round the world point `p`, without moving the world; the clip on the screen.
      window.shoot = (p, zoom, w, h) => {
        const c = g.camera, q = mod.geo.project(p.x, p.y);
        for (let i = 0; i < 3; ++i) { c.zoom = zoom; g.zoomGoal = zoom; c.x = q.x; c.y = q.y; goldfantasy.host.render((window.shotClock += 1 / 600)); }
        const sx = (q.x - c.x) * c.zoom + goldfantasy.host.width / 2, sy = (q.y - c.y) * c.zoom + goldfantasy.host.height / 2;
        return { x: Math.max(0, Math.min(goldfantasy.host.width - w, Math.round(sx - w / 2))), y: Math.max(0, Math.min(goldfantasy.host.height - h, Math.round(sy - h * 0.62))), width: w, height: h };
      };
      // A boss of a slot is sent once a game (`sendBoss`); staged again, the same one comes back whole.
      window.bosses = {};
      window.bossOf = (slot) => {
        let b = bosses[slot];
        if (b) { b.health = b.vigor; b.windupUntil = -1; t.beasts.push(b); }
        else { mod.boss.sendBoss(t, mod.gate.beyond, slot); b = bosses[slot] = t.beasts.find(mod.boss.isBoss); }
        return b;
      };
      window.reset = () => {
        t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
        mod.odin.position = { ...home }; mod.odin.path = [];
        t.editHour(12); snow(false);
      };
    });
    return { page, context, errors };
  };
  const zooms = { usual: [null, 720, 460], close: [5, 900, 560] };
  /** Shoots a strip: the world is stepped to each offset from the moment `start` returns, and drawn at both zooms. */
  const strip = async (page, name, offsets, focus) => {
    for (const [i, offset] of offsets.entries()) {
      await page.evaluate((offset) => { const t = goldfantasy.app.gameSession.game.town; step(Math.max(0, window.t0 + offset - t.time)); }, offset);
      for (const [zoomName, [zoom, w, h]] of Object.entries(zooms)) {
        const clip = await page.evaluate(([zoom, w, h, focus]) => shoot(window[focus] ?? mod.odin.position, zoom ?? usualZoom, w, h), [zoom, w, h, focus]);
        const file = `${name}-${zoomName}-${i}.png`;
        await page.screenshot({ path: resolve(out, file), clip });
        index.push({ name, zoom: zoomName, frame: i, offset, file });
      }
    }
    console.log(name);
  };
  // A slam's life: the mark from its start (0) to its strike at 1.6 s, then what the strike leaves.
  const slamOffsets = [0.08, 0.6, 1.2, 1.55, 1.64, 1.75, 1.95, 2.3, 3.0];
  /** Sets boss `slot` beside Odin on day `day` and steps until it begins a slam; `t0` is that moment. */
  const stageBoss = (page, slot, { snowy = false, crowd = 0, night = false, health = 1 } = {}) => page.evaluate(({ slot, snowy, crowd, night, health }) => {
    const t = goldfantasy.app.gameSession.game.town;
    reset();
    const { firstBossDay, secondBossDay } = mod.steps.stepRules;
    if (mod.steps.stepsOn()) day(chapterDay(Math.floor(slot / 2)) - 1 + (slot % 2 ? secondBossDay : firstBossDay));
    if (night) {
      t.editHour(22);
      for (let i = 0; i < 40 && !t.place(mod.catalog.Structure.Campfire, at(home, -2.2 - i * 0.1, 1.4), 0); ++i);
      for (const b of t.placed) b.progress = 1;
      ++t.changes;
    } else t.editHour(12);
    snow(snowy);
    child(home, -0.6, 0.35, slot >= 2 ? 'warrior' : 'worker');
    child(home, 0.5, -0.45, 'archer');
    for (let i = 0; i < crowd; ++i) child(home, -3 + (i % 8) * 0.75, -2 + Math.floor(i / 8) * 0.7, ['warrior', 'archer', 'breaker', 'mage'][i % 4]);
    for (let i = 0; i < crowd * 1.4; ++i) foe(i % 3 ? 'Swarmer' : 'Grunt', home, 3 + (i % 9) * 0.6, -3 + Math.floor(i / 9) * 0.6);
    const b = bossOf(slot);
    b.position = at(home, 1.8, 0.2); b.path = []; b.bornAt = -1;
    b.health = b.vigor * health;
    window.theBoss = b;
    untilCue(() => b.windupUntil >= 0, 14);
    window.t0 = t.time;
    window.markAt = { ...mod.odin.position };
    return { boss: mod.boss.bossName(t, b), winding: b.windupUntil >= 0 };
  }, { slot, snowy, crowd, night, health });

  if (want('fragment')) {
    for (const snowy of [false, true]) {
      const { page, context, errors } = await open(false);
      console.log(await stageBoss(page, 0, { snowy }));
      await strip(page, `fragment-slam-${snowy ? 'snow' : 'grass'}`, slamOffsets, 'markAt');
      if (errors.length) console.log(errors.slice(0, 5));
      await context.close();
    }
  }
  if (want('frost')) {
    // Its step's own ground and sky.
    for (const snowy of [false]) {
      const { page, context, errors } = await open();
      console.log(await stageBoss(page, 2, { snowy }));
      await strip(page, `frost-slam-${snowy ? 'snow' : 'grass'}`, [...slamOffsets, 3.4], 'markAt');
      if (errors.length) console.log(errors.slice(0, 5));
      await context.close();
    }
  }
  if (want('fire')) {
    // Its step's own ground and sky.
    for (const snowy of [false]) {
      const { page, context, errors } = await open();
      console.log(await stageBoss(page, 4, { snowy }));
      await strip(page, `fire-slam-${snowy ? 'snow' : 'grass'}`, [...slamOffsets, 3.4], 'markAt');
      if (errors.length) console.log(errors.slice(0, 5));
      await context.close();
    }
  }
  if (want('giant')) {
    for (const snowy of [false, true]) {
      const { page, context, errors } = await open(false);
      // The call comes at two thirds of its health: set just under it, it calls on its next step.
      console.log(await page.evaluate((snowy) => {
        const t = goldfantasy.app.gameSession.game.town;
        reset();
        day(chapterDay(0) - 1 + mod.steps.stepRules.secondBossDay);
        t.editHour(12);
        snow(snowy);
        child(home, -0.6, 0.35, 'worker');
        const b = bossOf(1);
        b.position = at(home, 2.4, 0.3); b.path = []; b.bornAt = -1;
        step(0.1);
        const before = t.beasts.length;
        b.health = b.vigor * 0.64;
        untilCue(() => t.beasts.length > before, 2);
        window.t0 = t.time;
        window.giantAt = { ...b.position };
        return { boss: mod.boss.bossName(t, b), swarm: t.beasts.length - before };
      }, snowy));
      await strip(page, `giant-summon-${snowy ? 'snow' : 'grass'}`, [0.02, 0.1, 0.25, 0.45, 0.8, 1.3], 'giantAt');
      if (errors.length) console.log(errors.slice(0, 5));
      await context.close();
    }
  }
  if (want('surtr')) {
    // Its step's own ground and sky.
    for (const snowy of [false]) {
      const { page, context, errors } = await open();
      console.log(await page.evaluate((snowy) => {
        const t = goldfantasy.app.gameSession.game.town;
        reset();
        day(mod.steps.stepRules.lastDay);
        t.editHour(12);
        snow(snowy);
        mod.odin.position = at(home, -1.5, 0);
        child(home, -0.6, 0.6, 'warrior'); child(home, 0.2, -0.5, 'archer');
        const b = bossOf(5);
        b.position = at(home, 2.5, 0); b.path = []; b.bornAt = -1;
        // The line comes before his first slam once his slam is held off.
        const seen = t.combatEvents().length;
        untilCue(() => t.combatEvents().slice(-8).some((e) => e.cue === mod.ranks.CombatCue.Telegraph && e.creature === -1 && e.at >= t.time - 0.02), 10);
        window.t0 = t.time;
        window.lineAt = { x: (b.position.x + mod.odin.position.x) / 2, y: (b.position.y + mod.odin.position.y) / 2 };
        return { boss: mod.boss.bossName(t, b), seen };
      }, snowy));
      await strip(page, `surtr-line-${snowy ? 'snow' : 'grass'}`, [0.05, 0.7, 1.3, 1.44, 1.55, 1.75, 2.1, 2.8], 'lineAt');
      if (errors.length) console.log(errors.slice(0, 5));
      await context.close();
    }
  }
  if (want('crowd')) {
    const { page, context, errors } = await open();
    console.log(await stageBoss(page, 0, { crowd: 32 }));
    await strip(page, 'crowd-slam', [0.8, 1.55, 1.66, 1.9, 2.4], 'markAt');
    console.log(await stageBoss(page, 4, { crowd: 32 }));
    await strip(page, 'crowd-fire', [0.8, 1.66, 1.9, 2.6], 'markAt');
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }
  if (want('night')) {
    const { page, context, errors } = await open();
    console.log(await stageBoss(page, 0, { night: true }));
    await strip(page, 'night-slam', [0.6, 1.4, 1.66, 2.0], 'markAt');
    console.log(await stageBoss(page, 4, { night: true }));
    await strip(page, 'night-fire', [0.6, 1.4, 1.66, 2.0, 2.8], 'markAt');
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }
  if (want('fall')) {
    const { page, context, errors } = await open();
    for (const [slot, name] of [[0, 'fragment'], [5, 'surtr']]) {
      await page.evaluate((slot) => {
        const t = goldfantasy.app.gameSession.game.town;
        reset();
        const { firstBossDay, secondBossDay } = mod.steps.stepRules;
        day(chapterDay(Math.floor(slot / 2)) - 1 + (slot % 2 ? secondBossDay : firstBossDay));
        t.editHour(12);
        child(home, -0.6, 0.35, 'warrior');
        const b = bossOf(slot);
        b.position = at(home, 1.8, 0.2); b.path = []; b.bornAt = -1;
        step(0.5);
        window.fallAt = { ...b.position };
        b.health = 0;
        window.t0 = t.time;
      }, slot);
      await strip(page, `fall-${name}`, [0.05, 0.2, 0.45, 0.9], 'fallAt');
    }
    if (errors.length) console.log(errors.slice(0, 5));
    await context.close();
  }
  await writeFile(resolve(out, 'index.json'), JSON.stringify(index, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
