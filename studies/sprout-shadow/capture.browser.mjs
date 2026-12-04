// Tree children's ground shadows (`sprout-ground-shadow.ts`) in the real app, on the Combat Simulator's field: children
// standing and walking by day and by night, a warrior's Leaping strike every frame close up, a raider's pounce, a crowd
// of 60 on a desktop and a phone, and a struck child flashing. Frames, GIFs and an index page go to --out.
//   node studies/sprout-shadow/capture.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => (process.argv.indexOf(name) >= 0 ? process.argv[process.argv.indexOf(name) + 1] : fallback),
  out = resolve(arg('--out', '/tmp/claude-1000/s/555682106192/scratchpad/sprout-shadow'));
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-sproutshadow'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const sets = [], errors = [];
try {
  await listenLocal(server);
  const port = server.httpServer.address().port;
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const views = {
    desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  };
  for (const [viewName, options] of Object.entries(views)) {
    const page = await browser.newPage(options);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
    await page.evaluate(async () => {
      goldfantasy.host.stop();
      window.clock = 100;
      window.m = {
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        gear: await import('/packages/engine/src/sprout-gear.ts'),
        geometry: await import('/packages/engine/src/geometry.ts'),
        monsters: await import('/packages/engine/src/town-monsters.ts'),
        combat: await import('/packages/engine/src/combat-events.ts'),
        exp: await import('/packages/engine/src/experiments.ts'),
        perks: await import('/packages/engine/src/odin-perks.ts'),
        foe: await import('/packages/engine/src/foe-skills.ts'),
      };
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
      g.paused = true;
      window.odin = t.folk.find((p) => p.name === 'Odin');
      window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
    });
    // kind: 'walk' (children walk across), 'leap' (one sword warrior, the card at 3), 'pounce' (a pouncing raider at a
    // child), 'crowd' (60 meet a group), 'struck' (a held line struck by raiders).
    const stage = (kind, hour) => page.evaluate(({ kind, hour }) => {
      const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town, R = m.combat.MonsterRank;
      m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
      t.editHour?.(hour);
      t.changes++;
      t.told = t.told.filter((e) => !e.startsWith('perk:units:leap') && !e.startsWith('round:'));
      t.told.push('round:4');
      if (kind === 'leap') for (let i = 0; i < 3; ++i) t.told.push('perk:units:leap');
      m.perks.refreshPerks(t);
      t.folk.splice(0, t.folk.length, odin);
      t.beasts.length = 0;
      const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
      odin.position = at(-3, -3);
      odin.path = [];
      window.hold = null;
      window.foeAt = null;
      const n = kind === 'crowd' ? 60 : kind === 'leap' ? 1 : kind === 'pounce' ? 3 : kind === 'struck' ? 6 : 6;
      for (let i = 0; i < n; ++i) {
        const p = m.sprouts.makeSprout(t, i % 3, mid, kind === 'leap' || i % 2 ? 'warrior' : 'worker');
        p.position = kind === 'crowd' ? at(-0.6 - Math.floor(i / 12) * 0.5, (i % 12 - 5.5) * 0.55) : at(-0.6, (i - (n - 1) / 2) * 0.7);
        p.health = 1;
        if (kind === 'leap') { p.equipment.weapon = 0; p.equipment.offhand = 0; m.gear.bear(p, 'wooden-sword', 'weapon'); }
        if (kind === 'walk') p.path = [at(-0.6 + 6, (i - 2.5) * 0.7)];
      }
      window.crew = t.folk.filter((q) => q !== odin);
      let foes = [];
      if (kind === 'pounce') {
        for (let gate = 0; gate < 6 && !foes.length; ++gate) {
          const f = m.monsters.sendRanks(t, gate, [R.Grunt]);
          if (f.length && m.foe.foeSkillOf(t, f[0]) === m.foe.FoeSkill.Pounce) foes = f;
          else t.beasts.length = 0;
        }
        foes.forEach((f) => { f.position = at(3.2, 0); f.path = []; f.health *= 20; });
        // Kept at its distance until it acts, the children held where they stand.
        window.foeAt = at(3.2, 0);
        window.hold = crew.map((q) => ({ q, at: { ...q.position } }));
      } else if (kind !== 'walk') {
        const count = kind === 'crowd' ? 30 : kind === 'leap' ? 3 : 8;
        foes = m.monsters.sendRanks(t, 0, Array.from({ length: count }, (_, i) => (i % 3 ? R.Grunt : R.Swarmer)));
        foes.forEach((f, i) => {
          f.position = kind === 'struck' ? at(0.1 + Math.floor(i / 6) * 0.4, (i % 6 - 2.5) * 0.7) : at(kind === 'leap' ? 4.4 : 3 + Math.floor(i / 10) * 0.5, (i % 10 - 4.5) * 0.6);
          f.path = [];
          f.health *= kind === 'struck' ? 1e4 : 3;
          f.ready = t.time + (kind === 'struck' ? 0.05 + (i % 5) * 0.1 : 1.2);
        });
        if (kind === 'struck') window.hold = crew.map((q) => ({ q, at: { ...q.position } }));
      }
      window.foes = foes;
      return foes.length;
    }, { kind, hour });
    const view = (zoom, follow) => page.evaluate(({ zoom, follow }) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, c = (follow === 'foe' ? foes[0] : crew[0]).position,
        p = m.geometry.project(c.x, c.y);
      g.camera.zoom = zoom;
      g.zoomGoal = zoom;
      g.camera.x = p.x + (follow === 'crowd' ? 30 : 0);
      g.camera.y = p.y - 6;
      window.follow = follow;
    }, { zoom, follow });
    const step = () => page.evaluate(() => {
      const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
      odin.health = 1;
      if (foeAt && foes[0] && !m.foe.foeActingWay(foes[0])) { foes[0].position = { ...foeAt }; foes[0].path = []; }
      if (hold) for (const { q, at } of hold) { q.position = { ...at }; q.health = 1; q.path = []; }
      t.advance(1 / 60);
      if (follow === 'crew' || follow === 'foe') {
        const c = (follow === 'foe' ? foes[0] : crew[0]).position, p = m.geometry.project(c.x, c.y);
        game.camera.x += (p.x - game.camera.x) * 0.2;
        game.camera.y += (p.y - 8 - game.camera.y) * 0.2;
      }
      game.unitSeconds += 1 / 60;
      for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
      goldfantasy.host.render((window.clock += 1 / 60));
      return {
        leaping: crew.some((p) => p.swing?.skill === 'opener'),
        lifted: foes.some((f) => m.foe.foeLift(t, f) > 0),
      };
    });
    const desk = viewName === 'desk';
    const cases = desk
      ? [
          ['day-close', 'walk', 11, 6, 'crew', 30, 1],
          ['night-close', 'walk', 22.5, 6, 'crew', 30, 1],
          ['day-normal', 'walk', 11, 2.46, 'crew', 10, 1],
          ['leap', 'leap', 11, 7, 'crew', 70, 'leaping'],
          ['pounce', 'pounce', 11, 6, 'foe', 50, 'lifted'],
          ['crowd', 'crowd', 11, 2.46, 'crowd', 10, 1],
          ['struck', 'struck', 11, 6, 'crew', 30, 1],
        ]
      : [['crowd', 'crowd', 11, 2.2, 'crowd', 10, 1]];
    for (const [name, kind, hour, zoom, follow, count, until] of cases) {
      const foes = await stage(kind, hour);
      await view(zoom, follow);
      if (desk) await page.mouse.move(2, 890);
      let warm = 0;
      if (until !== 1)
        for (; warm < 1800; ++warm) {
          const now = await step();
          if (now[until]) break;
        }
      else for (; warm < 40; ++warm) await step();
      const files = [];
      let hits = 0;
      // Back a few frames is impossible; start a little before by having warmed up to the first lifted frame.
      for (let i = 0; i < count; ++i) {
        hits += (await step())[until === 1 ? 'leaping' : until] ? 1 : 0;
        const file = `${viewName}-${name}-${String(i).padStart(2, '0')}.png`;
        await page.screenshot({ path: resolve(out, file) });
        files.push(file);
      }
      sets.push({ view: viewName, name, zoom, files, warm, hits, foes });
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
const gifs = [];
for (const s of sets) {
  if (s.files.length < 20) continue;
  for (const [label, ms] of [['real', 17], ['quarter', 67]]) {
    const gif = `${s.view}-${s.name}-${label}.gif`;
    execFileSync('python3', ['-c', `
import sys
from PIL import Image
out, ms, *files = sys.argv[1:]
frames = [Image.open(f).convert('RGB') for f in files]
w, h = frames[0].size
frames = [f.crop((w // 4, h // 4, w * 3 // 4, h * 3 // 4)) for f in frames]
frames[0].save(out, save_all=True, append_images=frames[1:], duration=int(ms), loop=0)
`, resolve(out, gif), String(ms), ...s.files.map((f) => resolve(out, f))]);
    gifs.push({ ...s, gif, label });
  }
}
const stills = sets.map((s) => ({ ...s, still: s.files[Math.floor(s.files.length / 2)] }));
const html = `<!doctype html><meta charset="utf-8"><title>Tree children's shadows</title>
<style>body{font:14px sans-serif;background:#1d1f2b;color:#eee;margin:16px}img{max-width:100%;border:1px solid #444}figure{display:inline-block;margin:8px;vertical-align:top}</style>
<h1>Tree children's ground shadows</h1>
<h2>Motion</h2>
${gifs.map((g) => `<figure><img src="${g.gif}"><figcaption>${g.view} ${g.name} at zoom ${g.zoom}, ${g.label === 'real' ? 'real time' : 'quarter speed'} (middle half of the screen)</figcaption></figure>`).join('\n')}
<h2>Stills</h2>
${stills.map((s) => `<figure><img src="${s.still}" width="${s.view === 'phone' ? 390 : 720}"><figcaption>${s.view} ${s.name} at zoom ${s.zoom}</figcaption></figure>`).join('\n')}`;
await writeFile(resolve(out, 'index.html'), html);
await writeFile(resolve(out, 'frames.json'), JSON.stringify({ sets, errors }, null, 1));
for (const s of sets) console.log(`${s.view} ${s.name}: warm ${s.warm}, ${s.hits} frames hit, ${s.foes} foes`);
console.log(`${errors.length} errors → ${out}`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
