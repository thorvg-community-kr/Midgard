// Raiders' blows and shots land only on who is there (`foe-strikes.ts`), and every shot casts a ground shadow
// (`shot-shadows.ts`), in the real app on the Combat Simulator's field: every frame of Odin walking across a line of
// spitters, a tree child standing under a spit, a grunt's bite on a child that stands and on one moved away during the
// wind-up, and volleys with their shadows; each frame notes the struck one's health read from the engine.
//   node studies/real-hits/capture.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : '/tmp/claude-1000/s/555682106192/scratchpad/real-hits');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-realhits'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const sets = [], errors = [], costs = {};
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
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
      strikes: await import('/packages/engine/src/foe-strikes.ts'),
      swing: await import('/packages/engine/src/swing.ts'),
      skills: await import('/packages/engine/src/foe-skills.ts'),
    };
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
    g.paused = true;
    m.skills.foeSkillSwitch.on = false;
    window.odin = t.folk.find((p) => p.name === 'Odin');
    window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
  });
  // along runs across the screen, across toward the viewer.
  const stage = (scene) => page.evaluate((scene) => {
    const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town, R = m.combat.MonsterRank;
    m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
    t.told = t.told.filter((e) => !e.startsWith('round:'));
    t.told.push('round:2');
    t.folk.splice(0, t.folk.length, odin);
    t.beasts.length = 0;
    const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
    window.at = at;
    window.scene = scene;
    window.subject = null;
    window.target = null;
    window.moved = false;
    odin.health = 1;
    odin.path = [];
    odin.position = at(-6, 6);
    const foes = (ranks, places) => {
      const list = m.monsters.sendRanks(t, 0, ranks);
      list.forEach((f, i) => { f.position = places(i); f.path = []; f.health = 1e4; f.ready = t.time + 0.1 + (i % 5) * 0.17; });
      return list;
    };
    if (scene === 'odin-walk') {
      odin.position = at(-3, 0);
      subject = odin;
      foes(Array(5).fill(R.Spitter), (i) => at(-3 + i * 1.5, -3.6));
    } else if (scene === 'child-stand') {
      subject = m.sprouts.makeSprout(t, 0, mid, 'worker');
      subject.position = at(0, 0);
      foes([R.Spitter], () => at(0, -3.2));
    } else if (scene === 'archers-rush') {
      for (let i = 0; i < 8; ++i) m.sprouts.makeSprout(t, i % 3, mid, i % 4 === 3 ? 'mage' : 'archer').position = at((i - 3.5) * 0.6, -2);
      const list = m.monsters.sendRanks(t, 0, Array(18).fill(0).map((_, i) => (i % 3 ? R.Swarmer : R.Grunt)));
      list.forEach((f, i) => { f.position = at((i % 6 - 2.5) * 0.8, 1.2 + Math.floor(i / 6) * 0.6); f.path = []; });
    } else if (scene === 'miss-close') {
      subject = null;
      window.archer = m.sprouts.makeSprout(t, 0, mid, 'archer');
      archer.position = at(-1, -1);
      window.target = foes([R.Grunt], () => at(1, 0.3))[0];
      window.sceneStart = t.time;
      window.again = false;
      target.ready = t.time + 100;
    } else if (scene === 'bite-stand' || scene === 'bite-dodge') {
      subject = m.sprouts.makeSprout(t, 0, mid, 'worker');
      subject.position = at(0, 0);
      foes([R.Grunt], () => at(0, -0.38));
    } else {
      const n = scene === 'cost' ? 48 : 6;
      for (let i = 0; i < n; ++i) m.sprouts.makeSprout(t, i % 3, mid, i % 3 === 2 ? 'mage' : 'archer').position = at((i % 6 - 2.5) * 0.7, -1.5 - Math.floor(i / 6) * 0.5);
      foes(Array(scene === 'cost' ? 48 : 8).fill(0).map((_, i) => (i % 2 ? R.Spitter : R.Grunt)), (i) => at((i % 8 - 3.5) * 0.8, 0.9 + Math.floor(i / 8) * 0.5));
    }
    window.fixed = t.folk.filter((q) => q !== odin).map((q) => ({ q, at: { ...q.position } }));
  }, scene);
  const view = (zoom, along = 0, across = -1) => page.evaluate(({ zoom, along, across }) => {
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, c = at(along, across), p = m.geometry.project(c.x, c.y);
    g.camera.zoom = zoom;
    g.zoomGoal = zoom;
    g.camera.x = p.x;
    g.camera.y = p.y;
  }, { zoom, along, across });
  const step = () => page.evaluate(() => {
    const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
    for (const { q, at: a } of fixed) if (q !== subject) { q.position = { ...a }; q.health = Math.max(q.health, 0.5); q.path = []; }
    if (scene === 'odin-walk') {
      const u = (t.time % 4) / 4, off = u < 0.5 ? -2 + 8 * u : 6 - 8 * u;
      odin.position = at(off, 0);
    } else if (subject && subject !== odin && !moved) { subject.position = { ...fixed.find((f) => f.q === subject).at }; subject.path = []; }
    const beast = t.beasts[0], w = beast && m.strikes.foeWindup(t, beast);
    // A raider set aside the moment an arrow is loosed at it.
    // An arrow loosed straight at it, then the raider set aside (as a fling would).
    if (scene === 'miss-close' && !moved && t.time > window.sceneStart + 0.2) { m.swing.looseShot(t, archer, target); target.position = at(1, 2.3); target.path = []; moved = true; }
    if (scene === 'miss-close' && moved && !window.again && t.time > window.sceneStart + 0.6) { window.again = true; m.swing.looseShot(t, archer, target); }
    if (scene === 'miss-close') { target.path = []; target.ready = t.time + 100; }
    if (scene === 'bite-dodge' && w && !moved && t.time - w.start > 0.05) { subject.position = at(0, 1.4); subject.path = []; moved = true; }
    if (moved && subject) { subject.path = []; }
    odin.path = [];
    const was = subject?.health;
    t.advance(1 / 60);
    game.unitSeconds += 1 / 60;
    for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
    const a = performance.now();
    goldfantasy.host.render((window.clock += 1 / 60));
    const ms = performance.now() - a;
    return {
      time: +t.time.toFixed(3), health: subject ? +subject.health.toFixed(4) : null, hurt: subject ? subject.health < was : false,
      windup: w ? +(w.contact - t.time).toFixed(3) : null, shots: m.strikes.foeShotsInFlight(t).length + m.swing.shotsInFlight(t).length,
      missed: m.strikes.foeShotsMissed(t).filter((x) => x.at === t.time).length, ms,
      ours: m.swing.shotsMissed(t).filter((x) => x.at === t.time).length, oursHit: m.swing.swingTally(t).shotHits, foeHealth: window.target ? +target.health.toFixed(3) : null,
    };
  });
  const cases = [
    ['odin-walk', 3.2, 90, [0, -1.5]], ['child-stand', 5, 60, [0, -1.5]], ['bite-stand', 7, 50, [0, 0]], ['bite-dodge', 7, 50, [0, 0.5]],
    ['volley', 4.5, 60, [0, 0.5]], ['volley', 2.46, 60, [0, 0.5]],
    ['archers-rush', 3.4, 150, [0, 0.8]], ['miss-close', 7, 60, [0, 0.4]],
  ];
  const only = process.env.ONLY?.split(',');
  for (const [name, zoom, count, [along, across]] of cases.filter(([n]) => !only || only.includes(n))) {
    await stage(name);
    await view(zoom, along, across);
    for (let i = 0; i < 8; ++i) await step();
    const files = [], notes = [];
    for (let i = 0; i < count; ++i) {
      const note = await step();
      const file = `${name}-z${zoom}-${String(i).padStart(2, '0')}.png`;
      await page.screenshot({ path: resolve(out, file) });
      files.push(file);
      notes.push(note);
    }
    sets.push({ name, zoom, files, notes });
  }
  // The frame's cost with many shots in flight, shadows and all.
  await stage('cost');
  await view(2.46, 0, 0.5);
  const ms = [], shots = [];
  for (let i = 0; i < 240; ++i) { const n = await step(); if (i > 40) { ms.push(n.ms); shots.push(n.shots); } }
  ms.sort((a, b) => a - b);
  costs.cost = { median: ms[ms.length >> 1], p95: ms[Math.floor(ms.length * 0.95)], shotsMost: Math.max(...shots), shotsMean: shots.reduce((a, b) => a + b, 0) / shots.length };
  await page.close();
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'frames.json'), JSON.stringify({ sets, errors, costs }, null, 1));
for (const s of sets) console.log(`${s.name} z${s.zoom}: our misses ${s.notes.reduce((a, n) => a + (n.ours ?? 0), 0)}, our hits to ${s.notes.at(-1).oursHit}; hurt frames ${s.notes.map((n, i) => (n.hurt ? i : null)).filter((i) => i !== null).join(',')}; misses ${s.notes.reduce((a, n) => a + n.missed, 0)}; shots most ${Math.max(...s.notes.map((n) => n.shots))}`);
console.log(JSON.stringify(costs));
console.log(`${errors.length} errors → ${out}`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
