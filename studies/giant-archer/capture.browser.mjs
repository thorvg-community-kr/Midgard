// The frost giant archer's draw and loose in the real app, on the Combat Simulator's field: one giant archer of the
// frost (day 5) shooting at a held line, frame by frame on twos, close (zoom 4.5) and at the usual zoom (2.46), its Ice
// arrow, and a day-5 battle frame at 2.46.
//   node studies/giant-archer/capture.browser.mjs [--out dir] [--label name]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; };
const out = resolve(arg('--out', '/tmp/claude-1000/giant-archer')), label = arg('--label', 'after');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-giantarcher'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${base}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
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
      steps: await import('/packages/engine/src/campaign-steps.ts'),
      skills: await import('/packages/engine/src/foe-skills.ts'),
    };
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
    g.paused = true;
    window.odin = t.folk.find((p) => p.name === 'Odin');
    window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
  });
  const stage = (ice) => page.evaluate((ice) => {
    const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town, S = m.steps, R = m.combat.MonsterRank;
    m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
    t.told = t.told.filter((e) => !e.startsWith('round:'));
    t.told.push('round:5');
    t.folk.splice(0, t.folk.length, odin);
    t.beasts.length = 0;
    const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
    odin.position = at(-1.6, 0);
    odin.path = [];
    for (let i = 0; i < 4; ++i) m.sprouts.makeSprout(t, i % 3, mid, 'warrior').position = at(-0.6, (i - 1.5) * 0.55);
    Object.assign(m.skills.foeSkillRules.cooldown, ice ? { least: 0.4, most: 0.8 } : { least: 999, most: 999 });
    m.skills.foeSkillRules.earlySlow = 1;
    let f;
    for (let tries = 0; tries < 300; ++tries) {
      const [b] = m.monsters.sendRanks(t, 0, [R.Spitter]);
      if (S.foeLook(t, b).body === S.FoeBody.Giant) { f = b; break; }
      t.beasts.splice(t.beasts.indexOf(b), 1);
    }
    f.position = at(2.6, 0);
    f.path = [];
    f.health = 1e4;
    f.ready = t.time + 0.3;
    window.foes = [f];
    window.line = t.folk.filter((q) => q !== odin).map((q) => ({ q, at: { ...q.position } }));
    window.odinAt = { ...odin.position };
    window.foeAt = { ...f.position };
  }, ice);
  const battle = () => page.evaluate(() => {
    const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town, R = m.combat.MonsterRank;
    Object.assign(m.skills.foeSkillRules.cooldown, { least: 6, most: 10 });
    t.beasts.length = 0;
    const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
    for (let i = 0; i < 10; ++i) m.sprouts.makeSprout(t, i % 3, mid, i % 3 ? 'warrior' : 'archer').position = at(-0.8 - (i % 2) * 0.5, (i - 4.5) * 0.5);
    const ranks = [R.Grunt, R.Spitter, R.Swarmer, R.Spitter, R.Brute, R.Grunt, R.Spitter, R.Swarmer];
    const fs = m.monsters.sendRanks(t, 0, [...ranks, ...ranks, ...ranks]);
    fs.forEach((f, i) => { f.position = at(1.2 + (i % 4) * 0.9, ((i >> 2) - 2.5) * 0.9); f.path = []; f.health = 1e4; });
    window.foes = fs;
    window.line = t.folk.filter((q) => q !== odin).map((q) => ({ q, at: { ...q.position } }));
    window.foeAt = null;
  });
  const view = (zoom) => page.evaluate((zoom) => {
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(mid.x, mid.y);
    g.camera.zoom = zoom; g.zoomGoal = zoom; g.camera.x = p.x + 20; g.camera.y = p.y - 20;
  }, zoom);
  const step = (ticks = 2) => page.evaluate((ticks) => {
    const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
    for (let k = 0; k < ticks; ++k) {
      for (const { q, at } of line) { q.position = { ...at }; q.health = 1; q.path = []; }
      odin.position = { ...odinAt }; odin.health = 1; odin.path = [];
      if (foeAt) for (const f of foes) { f.position = { ...foeAt }; f.path = []; }
      t.advance(1 / 60);
    }
    game.unitSeconds += ticks / 60;
    for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
    goldfantasy.host.render((window.clock += ticks / 60));
  }, ticks);
  for (const [name, ice, zoom, frames, clip] of [
    ['shot-close', false, 4.5, process.argv.includes('--full') ? 1 : 40, { x: 1000, y: 330, width: 320, height: 260 }],
    ['shot-246', false, 2.46, 40, { x: 880, y: 390, width: 160, height: 140 }],
    ['ice-close', true, 4.5, 40, { x: 1000, y: 330, width: 320, height: 260 }],
  ]) {
    await stage(ice);
    await view(zoom);
    for (let i = 0; i < 6; ++i) await step();
    for (let i = 0; i < frames; ++i) {
      await step();
      await page.screenshot({ path: resolve(out, `${label}-${name}-${String(i).padStart(2, '0')}.png`), ...(process.argv.includes('--full') ? {} : { clip }) });
    }
  }
  await battle();
  await view(2.46);
  for (let i = 0; i < 90; ++i) await step();
  await page.screenshot({ path: resolve(out, `${label}-battle-246.png`) });
} finally {
  await browser?.close();
  await server.close();
}
console.log(`${errors.length} errors → ${out}`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
