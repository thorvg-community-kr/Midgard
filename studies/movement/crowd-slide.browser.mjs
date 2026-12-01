// The crowd seen sliding or stepping, in the real app (the user, 2026-12-02: "the crowd moves too much as if sliding").
// A painted formation of tree children at the neck of the way in walks to its places, then a horde of 120 meets it.
// Frames are taken every other tick close up, for strips: the formation walking in, the horde bunching on the line.
// Per frame it also reads what the renderer drew: how many figures moved on screen while drawn in a walk, and how many
// moved while not (the slide).
//   node studies/movement/crowd-slide.browser.mjs [--out dir] [--seed 5]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; },
  out = resolve(flag('out') ?? 'artifacts/refactor/crowd-slide/frames'),
  seed = Number(flag('seed') ?? 5);
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const log = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const viewport = { width: 1280, height: 800 },
    context = await browser.newContext({ viewport, deviceScaleFactor: 1 }),
    page = await context.newPage();
  await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ rounds: true, randomBirth: false })));
  page.on('pageerror', (e) => log.push(`page error ${e.message}`));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
  // One tick and one frame, as the game at 60 a second.
  const play = (ticks) => page.evaluate((n) => { const g = goldfantasy.app.gameSession.game; for (let i = 0; i < n; i++) { g.town.advance(1 / 60); goldfantasy.host.render((window.clock += 1 / 60)); } }, ticks);
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
  await frames(30);
  await page.mouse.move(viewport.width - 8, viewport.height - 8);
  const staged = await page.evaluate(async () => {
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
    const s = await import('/packages/engine/src/sprouts.ts'), paint = await import('/packages/engine/src/formation-paint.ts'),
      rounds = await import('/packages/engine/src/raid-rounds.ts'), area = (await import('/packages/engine/src/play-area.ts')).playArea(t.world),
      monsters = await import('/packages/engine/src/town-monsters.ts'), ce = await import('/packages/engine/src/combat-events.ts'),
      geo = await import('/packages/engine/src/geometry.ts');
    window.S = { geo };
    // No level's cards stop the frames.
    (await import('/packages/engine/src/odin-dials.ts')).setOdinDials({ levels: 1e-6 });
    const gate = (area.entries[area.way] ?? area.entries[0]).gate, home = t.world.camp(),
      neck = t.grid.nearestWalkable({ x: home.x + (gate.x - home.x) * 0.45, y: home.y + (gate.y - home.y) * 0.45 });
    const kinds = ['warrior', 'warrior', 'breaker', 'archer', 'archer', 'mage'];
    for (let i = 0; i < 60; ++i)
      s.makeSprout(t, s.TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: home.x + ((i % 8) - 4) * 0.5, y: home.y + 1.5 + Math.floor(i / 8) * 0.5 }), kinds[i % kinds.length]);
    const along = Math.atan2(gate.y - home.y, gate.x - home.x), width = t.world.width();
    ['warrior', 'breaker', 'archer', 'mage'].forEach((kind, k) => {
      const back = k < 2 ? 0 : 1.2, side = k % 2 ? 5 : -5, cells = [];
      for (let i = 0; i < 10; ++i)
        cells.push(Math.floor(neck.y - Math.sin(along) * back + Math.sin(along + Math.PI / 2) * (side + i - 5)) * width +
          Math.floor(neck.x - Math.cos(along) * back + Math.cos(along + Math.PI / 2) * (side + i - 5)));
      paint.paintCells(t, kind, cells);
    });
    rounds.beginDay(t);
    // Odin a little behind the line's middle: the view follows him, so the line is in the middle of the frame.
    // Odin first stands between the home and the line, so the walk to the places is seen; he goes to the line later.
    o.position = t.grid.nearestWalkable({ x: (home.x + neck.x) / 2, y: (home.y + neck.y) / 2 + 1.5 });
    window.S.line = t.grid.nearestWalkable({ x: neck.x - Math.cos(along) * 0.6, y: neck.y - Math.sin(along) * 0.6 });
    const R = ce.MonsterRank, ranks = (n, i0) => Array.from({ length: n }, (_, i) => ((i + i0) % 7 === 0 ? R.Brute : (i + i0) % 3 === 0 ? R.Plain : R.Swarmer));
    for (let sent = 0; sent < 120; sent += 30) monsters.sendRanks(t, 0, ranks(30, sent));
    g.camera.zoom = g.zoomGoal = Number(new URLSearchParams(location.search).get('zoom') ?? 2.5);
    return { neck, gate, odin: o.position };
  });
  await frames(20);
  // The renderer's picture of each figure: where it was drawn and whether in a walk, read from the engine as the
  // renderer reads it (moved on screen, and pose: a swing or a stroke is no walk; a monster walks by `monsterFacing`).
  const sample = () => page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, now = t.time,
      P = (x, y) => g.camera.toScreen(window.S.geo.project(x, y), g.viewWidth, g.viewHeight);
    const kids = t.folk.filter((p) => p.race !== undefined && p.health > 0 && p.id !== t.folk[0].id).map((p) => {
      const at = P(p.position.x, p.position.y);
      return { id: p.id, x: at.x, y: at.y, posed: !!((p.swing && now < p.swing.end)), path: p.path.length };
    });
    const beasts = t.beasts.filter((m) => m.health > 0).map((m) => { const at = P(m.position.x, m.position.y); return { id: m.id, x: at.x, y: at.y, path: m.path.length }; });
    return { time: now, kids, beasts };
  });
  const record = async (name, ticks, every) => {
    const samples = [];
    for (let i = 0; i < ticks; i += every) {
      await play(every);
      await page.screenshot({ path: resolve(out, `${name}-${String(i / every).padStart(3, '0')}.png`), clip: { x: 0, y: 60, width: 1280, height: 740 } });
      samples.push(await sample());
    }
    return samples;
  };
  const forming = await record('form', 120, 2);
  // On to the contact: the horde reaches the line some seconds into the day.
  for (let k = 0; k < 40; ++k) {
    const near = await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; return t.folk.filter((p) => p.foe >= 0).length; });
    if (near >= 10) break;
    await play(30);
  }
  await page.evaluate(() => { goldfantasy.app.gameSession.game.town.folk[0].position = { ...window.S.line }; });
  await play(120);
  const battle = await record('battle', 180, 2);
  await writeFile(resolve(out, 'samples.json'), JSON.stringify({ staged, forming, battle }));
  console.log(JSON.stringify({ staged, frames: forming.length + battle.length, errors: log }));
} finally {
  await browser?.close();
  await server.close();
}
