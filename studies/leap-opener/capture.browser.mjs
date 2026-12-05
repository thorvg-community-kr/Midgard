// Leaping strike (`leap-opener.ts`) in the real app: every frame of a sword, an axe, a spear and a maul warrior each
// opening a fight with the leap at a close zoom, and a line of ten warriors meeting a group at the usual zoom, on a
// desktop and a phone; then the level card's picture on a desktop. Frames, GIFs (real time and a quarter speed) and an
// index page go to --out.
//   node studies/leap-opener/capture.browser.mjs [--out dir] [--level 3]
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => (process.argv.indexOf(name) >= 0 ? process.argv[process.argv.indexOf(name) + 1] : fallback),
  out = resolve(arg('--out', '/tmp/claude-1000/s/555682106192/scratchpad/leap-opener')),
  level = Number(arg('--level', '3'));
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-leap'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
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
      };
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
      g.paused = true;
      window.odin = t.folk.find((p) => p.name === 'Odin');
      window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
    });
    /** Warriors with `weapons` in a row, raiders `gap` tiles off, the card at `level`. */
    const stage = (weapons, foeCount, gap, level) => page.evaluate(({ weapons, foeCount, gap, level }) => {
      const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town, R = m.combat.MonsterRank;
      m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
      t.told = t.told.filter((e) => !e.startsWith('perk:units:leap'));
      for (let i = 0; i < level; ++i) t.told.push('perk:units:leap');
      m.perks.refreshPerks(t);
      t.folk.splice(0, t.folk.length, odin);
      t.beasts.length = 0;
      const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
      odin.position = at(-1.6, -weapons.length * 0.3 - 1);
      odin.path = [];
      const ids = { 'wooden-sword': 'wooden-sword', axe: 'wooden-axe', 'wooden-spear': 'wooden-spear', 'wooden-club': 'wooden-club' };
      weapons.forEach((w, i) => {
        const p = m.sprouts.makeSprout(t, i % 3, mid, 'warrior');
        p.position = at(-0.6, (i - (weapons.length - 1) / 2) * 0.6);
        p.equipment.weapon = 0;
        p.equipment.offhand = 0;
        if (w === 'axe') { p.equipment.tool1 = p.inventory.findIndex((s) => s?.item === 'wooden-axe') + 1; }
        else m.gear.bear(p, ids[w], 'weapon');
        p.health = 1;
      });
      const foes = m.monsters.sendRanks(t, 0, Array.from({ length: foeCount }, (_, i) => (i % 3 ? R.Grunt : R.Swarmer)));
      const front = Math.min(weapons.length, foeCount);
      foes.forEach((f, i) => {
        f.position = at(gap + Math.floor(i / front) * 0.5, (i % front - (front - 1) / 2) * (weapons.length * 0.6 / front));
        f.path = [];
        f.health *= 3;
        f.ready = t.time + 1.2;
      });
      window.crew = t.folk.filter((q) => q !== odin);
      return t.folk.map((p) => p.id);
    }, { weapons, foeCount, gap, level });
    const view = (zoom) => page.evaluate((zoom) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, c = crew[0].position,
        p = m.geometry.project(c.x + 0.8, c.y - 0.8);
      g.camera.zoom = zoom;
      g.zoomGoal = zoom;
      g.camera.x = p.x;
      g.camera.y = p.y - 4;
    }, zoom);
    const step = () => page.evaluate(() => {
      const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
      odin.health = 1;
      t.advance(1 / 60);
      if (window.follow) {
        const c = crew[0].position, p = m.geometry.project(c.x, c.y);
        game.camera.x += (p.x + 30 - game.camera.x) * 0.2;
        game.camera.y += (p.y - 8 - game.camera.y) * 0.2;
      }
      game.unitSeconds += 1 / 60;
      for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
      goldfantasy.host.render((window.clock += 1 / 60));
      let near = Infinity;
      for (const p of crew) for (const f of t.monsters()) if (f.health > 0) near = Math.min(near, Math.hypot(f.position.x - p.position.x, f.position.y - p.position.y));
      return { leaping: crew.map((p) => p.swing?.skill === 'opener'), near };
    });
    const single = [['sword', ['wooden-sword']], ['axe', ['axe']], ['spear', ['wooden-spear']], ['maul', ['wooden-club']]];
    const cases = [
      ...single.filter(([name]) => name === 'sword').map(([, w]) => ['clump', w, 3, 3.2, viewName === 'desk' ? 5 : 4.5, 64]),
      ['line', ['wooden-sword', 'axe', 'wooden-spear', 'wooden-club', 'wooden-sword', 'axe', 'wooden-spear', 'wooden-club', 'wooden-sword', 'axe'], 14, 4.6, viewName === 'desk' ? 2.46 : 2.2, 72],
    ];
    for (const [name, weapons, foes, gap, zoom, count] of cases) {
      await stage(weapons, foes, gap, level);
      await view(zoom);
      await page.evaluate((on) => { window.follow = on; }, name !== 'line');
      if (viewName === 'desk') await page.mouse.move(2, 890);
      // Run up to the first leap, then frame it from a few frames before.
      let warm = 0;
      for (; warm < 400; ++warm) {
        const now = await step();
        if (now.leaping.some(Boolean) || now.near < 3.6) break;
      }
      const files = [];
      let leapt = 0;
      for (let i = 0; i < count; ++i) {
        leapt += (await step()).leaping.some(Boolean) ? 1 : 0;
        const file = `${viewName}-${name}-${String(i).padStart(2, '0')}.png`;
        await page.screenshot({ path: resolve(out, file) });
        files.push(file);
      }
      sets.push({ view: viewName, name, zoom, files, warm, leapt });
    }
    await page.close();
  }
  // The level card: a new game on a desktop, the catalog cut down so the card is dealt.
  const page = await browser.newPage(views.desk);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const frames = (n, s = 1 / 60) => page.evaluate(({ n, s }) => {
    for (let i = 0; i < n; i++) goldfantasy.host.render((window.shotClock += s));
  }, { n, s });
  const bounds = (id, menu = false) => page.evaluate(({ id, menu }) => {
    const app = goldfantasy.app;
    return (menu ? app.overlay : app.gameSession?.game?.context)?.controls.find((c) => c.enabled && c.id === id)?.bounds;
  }, { id, menu });
  await frames(4, 0.16);
  const start = await bounds('new-game', true);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8, 0.16);
  await page.keyboard.press('Escape');
  await frames(30, 0.16);
  await page.evaluate(async () => {
    const game = goldfantasy.app.gameSession.game;
    goldfantasy.app.gameSession.services.frameTime = () => window.shotClock;
    const level = await import('/packages/engine/src/level-up.ts'), perks = await import('/packages/engine/src/odin-perks.ts'),
      person = await import('/packages/engine/src/person.ts');
    const odin = game.town.folk[0], up = () => level.gainExperience(game.town, odin, person.odinLevelNeed(odin.level) - odin.experience);
    for (let i = 0; i < 16; ++i) {
      up();
      const three = perks.perkOffer(game.town)?.fixed === false;
      perks.takeOffered(game.town, 0);
      if (three) break;
    }
    // Levels and choices out of sight until an offer deals the card.
    for (let i = 0; i < 80; ++i) {
      up();
      if (perks.perkOffer(game.town)?.cards.some((c) => c.id === 'units:leap')) break;
      perks.takeOffered(game.town, 0);
    }
  });
  for (let i = 0; i < 200 && !(await bounds('perk-cards/card-2')); ++i) await frames(1, 0.05);
  await frames(60);
  await page.mouse.move(10, 10);
  await frames(4);
  await page.screenshot({ path: resolve(out, 'card.png') });
  await page.close();
} finally {
  await browser?.close();
  await server.close();
}
// GIFs at real time (60 fps frames shown at 20 ms, every frame) and a quarter speed.
const gifs = [];
for (const s of sets) {
  for (const [label, ms] of [['real', 17], ['quarter', 67]]) {
    const gif = `${s.view}-${s.name}-${label}.gif`;
    execFileSync('python3', ['-c', `
import sys
from PIL import Image
out, ms, *files = sys.argv[1:]
frames = [Image.open(f).convert('RGB') for f in files]
w, h = frames[0].size
if w > 900: frames = [f.resize((w * 2 // 3, h * 2 // 3)) for f in frames]
frames[0].save(out, save_all=True, append_images=frames[1:], duration=int(ms), loop=0)
`, resolve(out, gif), String(ms), ...s.files.map((f) => resolve(out, f))]);
    gifs.push({ ...s, gif, label });
  }
}
const html = `<!doctype html><meta charset="utf-8"><title>Leaping strike</title>
<style>body{font:14px sans-serif;background:#1d1f2b;color:#eee;margin:16px}img{max-width:100%;border:1px solid #444}figure{display:inline-block;margin:8px;vertical-align:top}</style>
<h1>Leaping strike (card level ${level})</h1>
<figure><img src="card.png" width="720"><figcaption>The level card dealt (desktop)</figcaption></figure>
${gifs.map((g) => `<figure><img src="${g.gif}"><figcaption>${g.view} ${g.name} at zoom ${g.zoom}, ${g.label === 'real' ? 'real time' : 'quarter speed'}</figcaption></figure>`).join('\n')}`;
await writeFile(resolve(out, 'index.html'), html);
await writeFile(resolve(out, 'frames.json'), JSON.stringify({ sets, errors }, null, 1));
for (const s of sets) console.log(`${s.view} ${s.name}: leap after ${s.warm} ticks, ${s.leapt} frames in the leap`);
console.log(`${errors.length} errors → ${out}`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
