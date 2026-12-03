// The varieties of mage and archer (`kind-varieties.ts`) on the Combat Simulator's field in the real app: the fire
// mage, the ice mage, the healer, the archer and the skald at each tier standing, then casting against a held line of
// raiders (healers with wounded beside them), and a crowd of them at the game's widest zoom.
//   node studies/kind-varieties/look.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : 'artifacts/refactor/kind-varieties');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const shots = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  const render = (n = 1) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
  await render(20);
  await page.evaluate(async () => {
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
    window.m = {
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      varieties: await import('/packages/engine/src/kind-varieties.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      person: await import('/packages/engine/src/person.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
      monsters: await import('/packages/engine/src/town-monsters.ts'),
      combat: await import('/packages/engine/src/combat-events.ts'),
      rows: await import('/packages/engine/src/odin-skill-rows.ts'),
      exp: await import('/packages/engine/src/experiments.ts'),
    };
    m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false, kindUpgrades: true });
    g.paused = true;
    const odin = t.folk.find((p) => p.name === 'Odin');
    t.folk.splice(0, t.folk.length, odin);
    t.beasts.length = 0;
    odin.position = { x: odin.position.x - 30, y: odin.position.y - 30 };
    window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
    // Tree children of each variety, by lot: made until each variety has its three, one a tier.
    const want = ['fire', 'lightning', 'ice', 'healer', 'archer', 'skald'], got = Object.fromEntries(want.map((v) => [v, []]));
    for (let i = 0; i < 400 && want.some((v) => got[v].length < 3); ++i) {
      const type = i % 2 ? 'archer' : 'mage', p = m.sprouts.makeSprout(t, i % 3, mid, type), v = m.varieties.varietyOf(t, p);
      if (got[v].length < 3) got[v].push(p);
      else t.folk.splice(t.folk.indexOf(p), 1);
    }
    window.cast = got;
    want.forEach((v, col) => got[v].forEach((p, row) => {
      p.level = row + 1;
      p.position = { x: mid.x + (col - 2) * 0.4 + (row - 1) * 0.6, y: mid.y - (col - 2) * 0.4 + (row - 1) * 0.6 };
      p.path = [];
      ++p.lookRevision;
    }));
    m.perks.refreshPerks(t);
  });
  const view = (zoom, dx = 0, dy = 0) => page.evaluate(({ zoom, dx, dy }) => {
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(mid.x + dx, mid.y + dy);
    g.camera.zoom = zoom;
    g.zoomGoal = zoom;
    // The simulator's results stand at the right: the scene is kept to the left of them.
    g.camera.x = p.x + 260 / zoom;
    g.camera.y = p.y - 40 / zoom;
  }, { zoom, dx, dy });
  // Each in its place, held there over a few ticks so the picture shows it there.
  const place = () => page.evaluate(() => {
    const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town;
    for (let k = 0; k < 3; ++k) {
      ['fire', 'lightning', 'ice', 'healer', 'archer', 'skald'].forEach((v, col) => cast[v].forEach((p, row) => {
        p.position = { x: mid.x + (col - 2) * 0.4 + (row - 1) * 0.6, y: mid.y - (col - 2) * 0.4 + (row - 1) * 0.6 };
        p.path = [];
      }));
      t.advance(1 / 60);
      goldfantasy.host.render((window.clock += 1 / 60));
    }
  });
  const shoot = async (name, label, clip) => {
    await render(2);
    await page.screenshot({ path: resolve(out, name), clip: clip ?? { x: 0, y: 95, width: 745, height: 705 } });
    shots.push({ file: name, label });
  };
  // Standing: each variety in a column, tiers one to three down it.
  await render(30);
  await view(5.5, 0, 0);
  await place();
  await shoot('standing.png', 'Standing, tiers 1 to 3 down each column: fire mage, ice mage, healer, archer, skald');
  for (const [i, v] of ['fire', 'lightning', 'ice', 'healer', 'archer', 'skald'].entries()) {
    await view(12, (i - 2) * 0.4, -(i - 2) * 0.4);
    await place();
    await shoot(`close-${v}.png`, `${v}, close: tiers 1 to 3`);
  }
  // Casting: a held line of raiders before them, the wounded beside the healers.
  await page.evaluate(() => {
    const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town;
    const foes = m.monsters.sendRanks(t, 0, Array.from({ length: 10 }, () => m.combat.MonsterRank.Grunt));
    foes.forEach((f, i) => {
      f.position = { x: mid.x - 2.6 + i * 0.4, y: mid.y - 2.6 - i * 0.4 };
      f.path = [];
      f.health = 1e4;
    });
    window.foes = foes;
    for (const p of t.folk) if (p.name !== 'Odin') { p.activity = m.person.Activity.Fighting; p.ready = 0; }
    for (const p of cast.healer.concat(cast.archer)) p.health = 0.35;
  });
  const step = (seconds) => page.evaluate((seconds) => {
    const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town;
    for (let k = 0; k < Math.round(seconds * 60); ++k) {
      for (const f of foes) { m.rows.holdFast(f, t.time + 30); f.ready = t.time + 5; }
      for (const p of t.folk) p.path = [];
      t.advance(1 / 60);
      if (k % 2) goldfantasy.host.render((window.clock += 1 / 30));
    }
  }, seconds);
  await view(6, -1, -1);
  for (let i = 0; i < 8; ++i) {
    await step(i ? 0.35 : 0.6);
    await shoot(`casting-${i}.png`, `Casting, ${(0.6 + 0.35 * i).toFixed(2)} s in`);
  }
  const tallies = await page.evaluate(async () => {
    const healing = await import('/packages/engine/src/sprout-healing.ts'), song = await import('/packages/engine/src/skald-song.ts');
    return { mended: healing.healTally, songs: song.songTally };
  });
  // A crowd at the widest zoom: forty of the five varieties.
  await page.evaluate(() => {
    const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town;
    for (let i = 0; i < 60; ++i) {
      const p = m.sprouts.makeSprout(t, i % 3, mid, i % 2 ? 'archer' : 'mage');
      p.position = { x: mid.x + 3 + (i % 10) * 0.45 + Math.floor(i / 10) * 0.5, y: mid.y + 3 - (i % 10) * 0.45 + Math.floor(i / 10) * 0.5 };
      p.path = [];
    }
    m.perks.refreshPerks(t);
  });
  await step(1.2);
  await view(2.46, 3, 2);
  await shoot('crowd.png', 'Sixty at the widest zoom (crowd cut)');
  await view(4, 4.5, 3.2);
  await shoot('crowd-usual.png', 'The crowd at zoom 4');
  await writeFile(resolve(out, 'shots.json'), JSON.stringify({ shots, tallies, errors }, null, 1));
  console.log(JSON.stringify({ tallies, errors }));
} finally {
  await browser?.close();
  await server.close();
}
