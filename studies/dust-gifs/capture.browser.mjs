// The dust walkers kick up (`footfall-dust.ts`, `run-dust.ts`) as GIFs, on the Combat Simulator's field: for each kind
// of walker, (a) back and forth, (b) one way to the left, (c) a move then a stop, driven by the engine's own orders and
// paths, the view fixed so a cloud that stays where it was born reads as staying.
//   node studies/dust-gifs/capture.browser.mjs [--out DIR] [--only name,name] [--zooms 5,2.46] [--tag after]
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  out = resolve(opt('out', '/tmp/claude-1000/dust-gifs')),
  tag = opt('tag', 'after'),
  only = opt('only', '').split(',').filter(Boolean),
  zooms = opt('zooms', '5,2.46').split(',').map(Number);
const units = [
  { name: 'child-walk', kind: 'sprout', tier: 1 },
  { name: 'child-run', kind: 'sprout', tier: 1, run: true },
  { name: 'child3-run', kind: 'sprout', tier: 3, run: true },
  { name: 'odin-walk', kind: 'odin' },
  { name: 'hound-rush', kind: 'raider', rank: 'Stalker', rush: true },
  { name: 'grunt-walk', kind: 'raider', rank: 'Grunt' },
  { name: 'brute-walk', kind: 'raider', rank: 'Brute' },
  { name: 'boss-walk', kind: 'boss' },
].filter((u) => !only.length || only.includes(u.name));
// Legs in world tiles along the screen's x (negative is left), and seconds to stand at the end.
const scenarios = {
  'back-forth': { legs: [-5, 5, -5], stand: 0.3 },
  'one-way': { legs: [-8], stand: 0.3 },
  'stop': { legs: [-4], stand: 1.5 },
};
const frames = resolve(out, 'frames', tag);
await mkdir(frames, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-dustgifs'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const made = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 2400, height: 1000 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ steps: true, bosses: true, merge: false, kindUpgrades: true })));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
  await page.evaluate(async () => {
    goldfantasy.host.stop();
    window.clock = 100;
    window.m = {
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      monsters: await import('/packages/engine/src/town-monsters.ts'),
      combat: await import('/packages/engine/src/combat-events.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
      rush: await import('/packages/engine/src/raider-rush.ts'),
      raids: await import('/packages/engine/src/raid-progression.ts'),
      run: await import('/packages/engine/src/sprout-run.ts'),
      boss: await import('/packages/engine/src/boss-raids.ts'),
      gate: await import('/packages/engine/src/gate-progression.ts'),
      band: await import('/packages/engine/src/odin-band.ts'),
    };
    m.raids.siegeRaids.rushNear = 0;
    m.raids.siegeRaids.rushMost = 1e4;
  });
  for (const unit of units) for (const [scene, { legs, stand }] of Object.entries(scenarios)) for (const zoom of zooms) {
    const info = await page.evaluate(({ unit, legs }) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town, R = m.combat.MonsterRank;
      g.paused = true;
      t.told = t.told.filter((e) => !e.startsWith('round:'));
      t.told.push('round:2');
      t.editHour?.(12);
      const odin = t.folk.find((p) => p.name === 'Odin') ?? window.theOdin;
      window.theOdin = odin;
      t.folk.splice(0, t.folk.length, odin);
      t.beasts.length = 0;
      const mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
      const along = (d, from) => ({ x: from.x + d / Math.SQRT2, y: from.y - d / Math.SQRT2 });
      const start = { ...mid };
      const points = [start];
      for (const d of legs) points.push(t.grid.nearestWalkable(along(d, points.at(-1))));
      // Odin stands well away unless he is the walker.
      odin.position = unit.kind === 'odin' ? { ...start } : { x: mid.x + 14, y: mid.y + 14 };
      odin.path = [];
      let who = odin;
      if (unit.kind === 'sprout') {
        who = m.sprouts.makeSprout(t, 0, start, unit.run ? 'warrior' : 'worker');
        who.position = { ...start };
        who.level = unit.tier;
      } else if (unit.kind === 'raider') {
        [who] = m.monsters.sendRanks(t, 0, [R[unit.rank]], true);
      } else if (unit.kind === 'boss') {
        if (!window.theBoss) { m.boss.sendBoss(t, m.gate.beyond, 0); window.theBoss = t.beasts.find(m.boss.isBoss); }
        else { theBoss.health = theBoss.vigor; theBoss.windupUntil = -1; t.beasts.push(theBoss); }
        who = theBoss;
      }
      if (!who) return { error: 'no walker' };
      m.band.setShare(t, 0);
      if (unit.kind === 'raider' || unit.kind === 'boss') t.folk.splice(0, t.folk.length);
      if (who !== odin) { who.position = { ...start }; who.path = []; }
      window.walk = { who, points, leg: 1, standing: 0, odinAt: { ...odin.position } };
      const box = points.map((p) => m.geometry.project(p.x, p.y));
      const xs = box.map((p) => p.x), ys = box.map((p) => p.y);
      return { c: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }, w: Math.max(...xs) - Math.min(...xs) };
    }, { unit, legs });
    if (info.error) { errors.push(`${unit.name}: ${info.error}`); continue; }
    // A tall walker's head is above its feet: the view is set a little above the path.
    const lift = unit.kind === 'boss' ? 40 : unit.rank === 'Brute' ? 18 : unit.kind === 'odin' ? 16 : 8;
    const width = Math.min(2400, Math.round((info.w + 140) * zoom)), height = Math.min(1000, Math.round((unit.kind === 'boss' ? 190 : 110) * zoom));
    const clip = { x: Math.round(1200 - width / 2), y: Math.round(500 - height * 0.62), width, height };
    const step = (ticks) => page.evaluate(({ ticks, unit, zoom, info, lift }) => {
      const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town, w = walk, p = w.who;
      const odin = t.folk.find((q) => q.name === 'Odin') ?? { position: {}, health: 1 };
      let done = false;
      for (let k = 0; k < ticks; ++k) {
        if (p !== odin) { odin.position = { ...w.odinAt }; odin.path = []; }
        odin.health = 1;
        p.health = p.vigor ?? 1;
        if (unit.kind === 'sprout' && unit.run) m.run.noteFight(t, p);
        const goal = w.points[w.leg];
        if (goal) {
          const d = Math.hypot(p.position.x - goal.x, p.position.y - goal.y);
          if (d < 0.2) { w.leg += 1; w.ordered = false; }
          else if (!w.ordered || !p.path?.length) {
            w.ordered = true;
            if (unit.kind === 'sprout') t.orderMove([p.id], goal);
            else if (unit.kind === 'odin') t.orderMove([p.id], goal);
            else { p.path = [goal]; if (unit.rush) m.rush.setOutRunning(p, t.time); }
          }
        } else {
          // Stand: no way left.
          if (unit.kind === 'sprout' || unit.kind === 'odin') { if (!w.held) { t.orderHold?.([p.id]); w.held = true; } }
          else p.path = [];
          w.standing += 1 / 60;
        }
        t.advance(1 / 60);
      }
      done = !w.points[w.leg] && w.standing >= w.stand;
      game.unitSeconds += ticks / 60;
      game.camera.zoom = zoom; game.zoomGoal = zoom; game.camera.x = info.c.x; game.camera.y = info.c.y - lift;
      for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
      goldfantasy.host.render((window.clock += ticks / 60));
      return { done, at: { ...p.position }, leg: w.leg };
    }, { ticks, unit, zoom, info, lift });
    await page.evaluate((stand) => { walk.stand = stand; }, stand);
    const name = `${unit.name}-${scene}-z${zoom}`;
    const dir = resolve(frames, name);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    let state = await step(1), n = 0;
    const limit = 20 * 14;
    const shot = () => page.screenshot({ path: resolve(dir, `${String(n++).padStart(3, '0')}.png`), clip });
    while (n < limit && !state.done) { await shot(); state = await step(3); }
    // Some frames after: the dust left behind settles.
    for (let k = 0; k < 10; ++k) { await shot(); state = await step(3); }
    const gif = resolve(out, tag, `${name}.gif`);
    await mkdir(resolve(out, tag), { recursive: true });
    const scale = width > 1400 ? 'scale=iw*0.6:-1:flags=lanczos,' : '';
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '20', '-i', resolve(dir, '%03d.png'), '-vf',
      `${scale}split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none`, '-loop', '0', gif]);
    made.push({ unit: unit.name, scene, zoom, gif: `${tag}/${name}.gif`, frames: n, reached: state.leg });
    console.log(name, n, JSON.stringify(state.at), 'frames, legs reached', state.leg);
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, `${tag}.json`), JSON.stringify({ made, errors }, null, 1));
console.log(`${made.length} GIFs, ${errors.length} errors → ${out}/${tag}`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
