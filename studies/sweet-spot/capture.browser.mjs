// Damage numbers by how a blow landed (`sweet-spot.ts`, `combat-text.ts`) in the real app on the Combat Simulator's
// field: every frame of a sword warrior striking three raiders, an axe, a spear, a maul, a third-tier sword, Odin, an axe's
// crit and a kill, at a close zoom; then thirty-two tree children against eighty raiders at the usual zoom, rationed as the
// game rations them (the field's flag off).   node studies/sweet-spot/capture.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : '/tmp/claude-1000/s/555682106192/scratchpad/sweet-spot');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-sweetspot'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const shots = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const views = {
    desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  };
  for (const [viewName, options] of Object.entries(views).slice(0, 1)) {
    const page = await browser.newPage(options);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one&numbers=${process.env.NUMBERS ?? 'b'}${process.env.EDGE === 'off' ? '&numberEdge=off' : ''}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
    await page.evaluate(async () => {
      goldfantasy.host.stop();
      window.clock = 100;
      window.m = {
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        geometry: await import('/packages/engine/src/geometry.ts'),
        monsters: await import('/packages/engine/src/town-monsters.ts'),
        combat: await import('/packages/engine/src/combat-events.ts'),
        exp: await import('/packages/engine/src/experiments.ts'),
        gear: await import('/packages/engine/src/sprout-gear.ts'),
        kinds: await import('/packages/engine/src/kind-varieties.ts'),
        text: await import('/packages/native-renderer/src/combat-text.ts'),
      };
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
      g.paused = true;
      window.odin = t.folk.find((p) => p.name === 'Odin');
      window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
    });
    /** One striker of `who` facing `foes` raiders (a line of `count` of each weapon for the mixed fight). */
    const stage = (who, foeCount, count) => page.evaluate(({ who, foeCount, count }) => {
      const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town, R = m.combat.MonsterRank;
      m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
      t.told = t.told.filter((e) => !e.startsWith('round:'));
      t.told.push('round:2');
      t.folk.splice(0, t.folk.length, odin);
      t.beasts.length = 0;
      const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
      odin.position = at(who === 'odin' ? -0.6 : -1.4, who === 'odin' ? 0 : 1.6);
      odin.path = [];
      const make = (kind) => {
        if (kind === 'sword' || kind === 'spear' || kind === 'maul' || kind === 'axe') {
          const p = m.sprouts.makeSprout(t, 0, mid, 'warrior');
          p.equipment.weapon = 0;
          p.equipment.offhand = 0;
          if (kind === 'axe') p.equipment.tool1 = p.inventory.findIndex((s) => s?.item === 'wooden-axe') + 1;
          else m.gear.bear(p, { sword: 'wooden-sword', spear: 'wooden-spear', maul: 'wooden-club' }[kind], 'weapon');
          return p;
        }
        if (kind === 'bow') return m.sprouts.makeSprout(t, 1, mid, 'archer');
        for (let k = 0; k < 40; ++k) {
          const p = m.sprouts.makeSprout(t, 2, mid, 'mage');
          if (m.kinds.varietyOf(t, p) === kind) return p;
          t.folk.splice(t.folk.indexOf(p), 1);
        }
        return null;
      };
      const base = who.split('-')[0];
      const kinds = base === 'tier3' ? ['sword'] : base === 'crit' ? ['axe'] : base === 'kill' ? ['sword'] : who === 'mixed' ? ['sword', 'axe', 'spear', 'maul', 'bow', 'fire', 'lightning', 'ice'] : who === 'odin' ? [] : [who];
      const crew = [];
      for (let i = 0; i < count; ++i) for (const k of kinds) { const p = make(k); if (p) crew.push(p); }
      if (base === 'tier3') for (const p of crew) p.level = 3;
      window.roll0 ??= t.roll;
      t.roll = base === 'crit' ? () => 0 : window.roll0;
      window.killing = false;
      window.killMode = base === 'kill';
      const ranged = ['bow', 'fire', 'lightning', 'ice'].includes(who);
      crew.forEach((p, i) => {
        const far = who === 'mixed' ? (i % 8 >= 4 ? -1.8 : -0.3) : ranged ? -1.7 : -0.3;
        p.position = who === 'mixed' ? at(far - Math.floor(i / 16) * 0.4, ((i % 16) - 7.5) * 0.5) : at(far, 0);
        p.health = 1;
      });
      const foes = m.monsters.sendRanks(t, 0, Array.from({ length: foeCount }, (_, i) => (i % 4 === 3 ? R.Swarmer : R.Grunt)));
      foes.forEach((f, i) => {
        const front = who === 'mixed' ? 16 : 3;
        f.position = at(0.1 + Math.floor(i / front) * 0.45, ((i % front) - (front - 1) / 2) * (who === 'mixed' ? 0.5 : 0.55));
        f.path = [];
        f.health = 1e4;
        f.ready = t.time + 0.3 + i * 0.11;
      });
      window.line = t.folk.map((q) => ({ q, at: { ...q.position } }));
      window.foeAt = foes.map((f) => ({ f, at: { ...f.position } }));
      return crew.length;
    }, { who, foeCount, count });
    const view = (zoom, dy = -10) => page.evaluate(({ zoom, dy }) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(mid.x, mid.y);
      g.camera.zoom = zoom;
      g.zoomGoal = zoom;
      g.camera.x = p.x - 6;
      g.camera.y = p.y + dy;
    }, { zoom, dy });
    /** Ticks with everyone held on their ground; returns the hits of Odin's side and of the raiders in them. */
    const step = (ticks = 1) => page.evaluate((ticks) => {
      const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
      for (let k = 0; k < ticks; ++k) {
        for (const { q, at } of line) { q.position = { ...at }; q.health = 1; q.path = []; }
        for (const { f, at } of foeAt) { f.position = { ...at }; f.path = []; if (!killing) f.health = Math.max(f.health, 1e3); else if (f.health > 3) f.health = 2; }
        t.advance(1 / 60);
      }
      game.unitSeconds += ticks / 60;
      for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
      goldfantasy.host.render((window.clock += ticks / 60));
      const fresh = t.hits().filter((h) => t.time - h.at < ticks / 60 + 1e-6);
      const z = game.camera.zoom, boxes = m.text.shownBoxes.map((b) => ({ ...b }));
      let overlaps = 0;
      for (let i = 0; i < boxes.length; ++i) for (let j = i + 1; j < boxes.length; ++j) {
        const a = boxes[i], b = boxes[j], w = (Math.min(a.r, b.r) - Math.max(a.l, b.l)) * z, h = (Math.min(a.b, b.b) - Math.max(a.t, b.t)) * z;
        if (w > 2 && h > 2) overlaps++;
      }
      return { ours: fresh.filter((h) => !h.onPerson).length, theirs: fresh.filter((h) => h.onPerson && h.person >= 0).length, numbers: boxes.length, overlaps };
    }, ticks);
    const singles = viewName === 'desk' ? (process.env.ONLY?.split(',') ?? ['sword', 'axe', 'spear', 'maul', 'tier3', 'odin', 'crit', 'kill']) : [];
    for (const who of singles) {
      const made = await stage(who, 3, 1);
      await view(4.5, who === 'odin' ? -16 : -10);
      // Wait for our first blow, then every frame for 0.7 s.
      const shoots = ['bow', 'fire', 'lightning', 'ice'].includes(who);
      let waited = 0;
      for (; waited < 240 && !shoots; ++waited) if ((await step()).ours) break;
      // Then to the start of the next swing, so the strip shows its wind-up, contact and follow-through.
      const swinging = () => page.evaluate(() => !!(line.find(({ q }) => q !== odin)?.q ?? odin).swing);
      for (let k = 0; k < 120 && !shoots && (await swinging()); ++k) await step();
      for (let k = 0; k < 120 && !shoots && !(await swinging()); ++k) await step();
      const files = [];
      await page.evaluate(() => { window.killing = window.killMode; });
      for (let i = 0; i < (shoots ? 120 : 56); ++i) {
        const hits = await step();
        const file = `${process.env.NUMBERS ?? 'b'}-strip-${who}-${String(i).padStart(2, '0')}.png`;
        await page.screenshot({ path: resolve(out, file), clip: { x: 400, y: 250, width: 640, height: 360 } });
        files.push({ file, ...hits });
      }
      shots.push({ view: viewName, who, made, waited, files });
    }
    const made = await stage('mixed', 80, 4);
    await page.evaluate(() => { (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town.combatField = false; });
    await view(viewName === 'desk' ? 2.8 : 2.2, viewName === 'desk' ? -10 : -40);
    for (let i = 0; i < 60; ++i) await step();
    const files = [];
    const frames = viewName === 'desk' ? 40 : 1;
    for (let i = 0; i < frames; ++i) {
      const hits = await step(viewName === 'desk' ? 2 : 7);
      const file = `${process.env.NUMBERS ?? 'b'}-${viewName}-mixed-${String(i).padStart(2, '0')}.png`;
      await page.screenshot({ path: resolve(out, file) });
      files.push({ file, ...hits });
    }
    shots.push({ view: viewName, who: 'mixed', made, files });
    if (process.env.TIME) {
      // host.render's cost with numbers rationed (the game), unrationed (more than fifty alive) and switched off.
      const timing = (mode) => page.evaluate(async (mode) => {
        const pref = await import('/packages/native-renderer/src/damage-number-preference.ts'),
          game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
        pref.setDamageNumbers(mode !== 'off');
        t.combatField = mode === 'all';
        const times = [], alive = [];
        for (let i = 0; i < 240; ++i) {
          for (const { q, at } of line) { q.position = { ...at }; q.health = 1; q.path = []; }
          for (const { f, at } of foeAt) { f.position = { ...at }; f.path = []; f.health = Math.max(f.health, 1e3); }
          t.advance(1 / 60);
          game.unitSeconds += 1 / 60;
          const t0 = performance.now();
          goldfantasy.host.render((window.clock += 1 / 60));
          times.push(performance.now() - t0);
          alive.push(m.text.shownBoxes.length);
        }
        const q = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
        return { mode, median: q(times, 0.5), p95: q(times, 0.95), numbersMedian: q(alive, 0.5), numbersMax: Math.max(...alive) };
      }, mode);
      const results = [];
      for (const round of [1, 2]) for (const mode of ['game', 'all', 'off']) results.push({ round, ...(await timing(mode)) });
      shots.push({ view: viewName, who: 'timing', results, files: [] });
      console.log(JSON.stringify(results));
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, `shots-${process.env.NUMBERS ?? 'b'}.json`), JSON.stringify({ shots, errors }, null, 1));
console.log(`${shots.length} sets, ${errors.length} errors → ${out}`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
