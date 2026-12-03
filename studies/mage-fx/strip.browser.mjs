// The mages' thrown spells (`kind-skills.ts`, `shots-in-flight.ts`, `kind-skill-fx.ts`) on the Combat Simulator's field
// in the real app: for each element a mage before a held line of raiders, frame by frame on twos (cast, flight, impact),
// first its plain bolt, then at the third tier with its skills and the common spells, and a crowd at the widest zoom.
//   node studies/mage-fx/strip.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : 'artifacts/refactor/mage-fx');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const strips = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  await page.evaluate(async () => {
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
      skills: await import('/packages/engine/src/kind-skills.ts'),
    };
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
    g.paused = true;
    window.odin = t.folk.find((p) => p.name === 'Odin');
    window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
  });
  /** A mage of `variety` at `tier` before ten held raiders; with `skills` its tier skills and common spells cast. */
  const stage = (variety, tier, skills, crowd = 0) => page.evaluate(({ variety, tier, skills, crowd }) => {
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
    m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false, kindUpgrades: skills });
    t.folk.splice(0, t.folk.length, odin);
    t.beasts.length = 0;
    odin.position = { x: mid.x - 1.5, y: mid.y + 1.5 };
    odin.path = [];
    if (skills && !t.told.includes('perk:units:ward')) t.told.push('perk:units:ward');
    let p = null;
    for (let i = 0; i < 400 && !p; ++i) {
      const q = m.sprouts.makeSprout(t, i % 3, mid, 'mage');
      if (m.varieties.varietyOf(t, q) === variety) p = q;
      else t.folk.splice(t.folk.indexOf(q), 1);
    }
    p.level = tier;
    p.position = { ...mid };
    ++p.lookRevision;
    window.mage = p;
    const ally = m.sprouts.makeSprout(t, 0, mid, 'warrior');
    ally.position = { x: mid.x + 1.2, y: mid.y - 1.9 };
    ally.health = variety === 'healer' || skills ? 0.35 : 1;
    window.ally = ally;
    const extra = [];
    for (let i = 0; i < crowd; ++i) {
      const q = m.sprouts.makeSprout(t, i % 3, mid, i % 3 ? 'mage' : 'warrior');
      q.position = { x: mid.x + 1 + (i % 10) * 0.45, y: mid.y + 1 - (i % 10) * 0.45 + Math.floor(i / 10) * 0.6 };
      q.level = 1 + (i % 3);
      extra.push(q);
    }
    const foes = m.monsters.sendRanks(t, 0, Array.from({ length: 10 + crowd }, () => m.combat.MonsterRank.Grunt));
    foes.forEach((f, i) => {
      f.position = i < 10 ? { x: mid.x + 2 + Math.floor(i / 5) * 0.5 + (i % 5 - 2) * 0.45, y: mid.y - 2 + Math.floor(i / 5) * 0.5 + (i % 5 - 2) * 0.45 }
        : { x: mid.x - 1 + ((i - 10) % 10) * 0.45, y: mid.y - 3.5 - ((i - 10) % 10) * 0.45 + Math.floor((i - 10) / 10) * 0.6 };
      f.path = [];
      f.health = 1e4;
    });
    window.foes = foes;
    for (const q of t.folk) if (q !== odin) { q.activity = m.person.Activity.Fighting; q.ready = t.time + 0.2; }
    m.perks.refreshPerks(t);
  }, { variety, tier, skills, crowd });
  const view = (zoom, dx = 0, dy = 0) => page.evaluate(({ zoom, dx, dy }) => {
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(mid.x + dx, mid.y + dy);
    g.camera.zoom = zoom;
    g.zoomGoal = zoom;
    g.camera.x = p.x;
    g.camera.y = p.y;
  }, { zoom, dx, dy });
  /** One drawing on twos: two ticks, the raiders held, the cast unit kept where it stands. Returns its cast, if any. */
  const step = (ticks = 2) => page.evaluate((ticks) => {
    const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town;
    for (let k = 0; k < ticks; ++k) {
      for (const f of foes) { m.rows.holdFast(f, t.time + 30); f.ready = t.time + 5; }
      for (const q of t.folk) q.path = [];
      odin.position = { x: mid.x - 1.5, y: mid.y + 1.5 };
      t.advance(1 / 60);
    }
    goldfantasy.host.render((window.clock += ticks / 60));
    const cast = m.skills.castOf(t, mage);
    return cast ? cast.skill : mage.swing ? 'bolt' : '';
  }, ticks);
  /** Live particles of the spells' own recipes now. */
  const live = () => page.evaluate(async () => {
    const draw = await import('/packages/native-renderer/src/particles/particle-draw.ts'),
      g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, all = draw.particleCensus(g.renderer);
    return Object.fromEntries(Object.entries(all).filter(([k, n]) => n > 0 && /fireball|icicle|volt|ball|chain|arcane|heal-mote|ward|patch|burn|chill|flame/.test(k)));
  });
  const clip = { x: 280, y: 190, width: 720, height: 420 };
  async function strip(name, label, frames, wait = 0, until = null) {
    const files = [];
    for (let i = 0; i < wait; ++i) await step();
    // Wait for the act wanted to begin, so the strip opens on its anticipation.
    if (until) for (let i = 0; i < 400; ++i) { const now = await step(1); if (now === until) break; }
    const acts = [];
    for (let i = 0; i < frames; ++i) {
      acts.push(await step());
      if (i % 6 === 5) acts.push(JSON.stringify(await live()));
      const file = `${name}-${String(i).padStart(2, '0')}.png`;
      await page.screenshot({ path: resolve(out, file), clip });
      files.push(file);
    }
    strips.push({ name, label, files, acts });
  }
  // Plain bolts, each element: the staff's draw, the flight and the impact.
  for (const v of ['fire', 'lightning', 'ice', 'healer']) {
    await stage(v, 1, false);
    await view(4.5, 1.1, -1.1);
    await strip(`bolt-${v}`, `${v}: its plain shot (frames on twos, 1/30 s apart)`, 22, 0, 'bolt');
  }
  // Skills at the third tier: each element's tier skills and the common spells, as they come.
  const skills = { fire: ['runner', 'fireball', 'missiles', 'ward'], lightning: ['hammer', 'orb', 'missiles'], ice: ['runner', 'fan', 'missiles'] };
  for (const [v, list] of Object.entries(skills)) {
    for (const skill of list) {
      await stage(v, 3, true);
      await view(4.2, 1.1, -1.1);
      await strip(`${v}-${skill}`, `${v} mage, third tier: ${skill}`, 36, 0, skill);
    }
  }
  // A crowd: forty more of the kinds against forty more raiders, at the widest zoom and at zoom 4.
  await stage('fire', 3, true, 40);
  for (let i = 0; i < 90; ++i) await step();
  await view(2.46, 0, -1);
  await page.screenshot({ path: resolve(out, 'crowd-wide.png') });
  await view(4, 0, -1.5);
  for (let i = 0; i < 6; ++i) await step();
  await page.screenshot({ path: resolve(out, 'crowd-usual.png') });
  const census = await page.evaluate(async () => {
    const sys = await import('/packages/native-renderer/src/particles/particle-system.ts');
    return Object.keys(sys).join(',');
  });
  await writeFile(resolve(out, 'strips.json'), JSON.stringify({ strips, errors, census }, null, 1));
  console.log(JSON.stringify({ count: strips.length, errors }));
  for (const s of strips) console.log(s.name, [...new Set(s.acts)].join(' | '));
} finally {
  await browser?.close();
  await server.close();
}
