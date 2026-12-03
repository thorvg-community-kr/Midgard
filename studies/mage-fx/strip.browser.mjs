// The mages' thrown spells (`kind-skills.ts`, `shots-in-flight.ts`, `kind-skill-fx.ts`) on the Combat Simulator's field
// in the real app: for each element a mage before a held line of raiders, frame by frame on twos (cast, flight, impact),
// first its plain bolt, then at the third tier with its skills and the common spells, and a crowd at the widest zoom.
// `--only runner,deaths,launch,live` takes only those sections: the runners at two zooms, a fight where heavy and plain blows
// fell raiders, the staff's launch close up for both facings and every tier, and the fire runner in a live fight at real
// speed and in slow motion (`live`).
//   node studies/mage-fx/strip.browser.mjs [--out dir] [--only sections]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : 'artifacts/refactor/mage-fx');
await mkdir(out, { recursive: true });
const onlyAt = process.argv.indexOf('--only'),
  only = onlyAt >= 0 ? new Set(process.argv[onlyAt + 1].split(',')) : null,
  wants = (section) => !only || only.has(section);
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const strips = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  // The live section is framed for a wider page; a resize after load is not taken up by the stopped host.
  const page = await browser.newPage({ viewport: only?.has('live') ? { width: 1800, height: 900 } : { width: 1280, height: 800 } });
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
  const stage = (variety, tier, skills, crowd = 0, side = 1, frail = false, line = false) => page.evaluate(({ variety, tier, skills, crowd, side, frail, line }) => {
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
      f.position = i < 10 ? { x: mid.x + side * (2 + Math.floor(i / 5) * 0.5 + (i % 5 - 2) * 0.45), y: mid.y - side * (2 - Math.floor(i / 5) * 0.5 - (i % 5 - 2) * 0.45) }
        : { x: mid.x - 1 + ((i - 10) % 10) * 0.45, y: mid.y - 3.5 - ((i - 10) % 10) * 0.45 + Math.floor((i - 10) / 10) * 0.6 };
      // In a line the raiders stand across the screen to the right of the mage, a little apart, for a runner to cross.
      if (line && i < 10) f.position = { x: mid.x + 0.9 + i * 0.32, y: mid.y - 0.9 - i * 0.32 + ((i % 3) - 1) * 0.25 };
      f.path = [];
      f.health = frail ? 0.6 : 1e4;
    });
    window.foes = foes;
    for (const q of t.folk) if (q !== odin) { q.activity = m.person.Activity.Fighting; q.ready = t.time + 0.2; }
    m.perks.refreshPerks(t);
  }, { variety, tier, skills, crowd, side, frail, line });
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
    // The figures pose on the unpaused clock (`unitSeconds`), which a paused game does not run: run it by hand.
    (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.unitSeconds += ticks / 60;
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
  async function strip(name, label, frames, wait = 0, until = null, area = clip) {
    const files = [];
    for (let i = 0; i < wait; ++i) await step();
    // Wait for the act wanted to begin, so the strip opens on its anticipation.
    if (until) for (let i = 0; i < 400; ++i) { const now = await step(1); if (now === until) break; }
    const acts = [];
    for (let i = 0; i < frames; ++i) {
      acts.push(await step());
      if (i % 6 === 5) acts.push(JSON.stringify(await live()));
      const file = `${name}-${String(i).padStart(2, '0')}.png`;
      await page.screenshot({ path: resolve(out, file), clip: area });
      files.push(file);
    }
    strips.push({ name, label, files, acts });
  }
  // Plain bolts, each element: the staff's draw, the flight and the impact.
  for (const v of wants('bolts') ? ['fire', 'lightning', 'ice', 'healer'] : []) {
    await stage(v, 1, false);
    await view(4.5, 1.1, -1.1);
    await strip(`bolt-${v}`, `${v}: its plain shot (frames on twos, 1/30 s apart)`, 22, 0, 'bolt');
  }
  // Skills at the third tier: each element's tier skills and the common spells, as they come.
  const skills = { fire: ['runner', 'fireball', 'missiles', 'ward'], lightning: ['hammer', 'orb', 'missiles'], ice: ['runner', 'fan', 'missiles'] };
  for (const [v, list] of wants('skills') ? Object.entries(skills) : []) {
    for (const skill of list) {
      await stage(v, 3, true);
      await view(4.2, 1.1, -1.1);
      await strip(`${v}-${skill}`, `${v} mage, third tier: ${skill}`, 36, 0, skill);
    }
  }
  // The runners: a low shot with a long tail, the ground blazing (or ice jutting) behind it as it passes.
  for (const v of wants('runner') ? ['fire', 'ice'] : []) {
    // The close view looks at the far end of the run, where the fire runner's blaze spreads.
    for (const [zoom, tag, ahead] of [[4.2, '', 2.4], [7, '-close', 3.6]]) {
      await stage(v, 2, true, 0, 1, false, true);
      await view(zoom, ahead, -ahead);
      await strip(`${v}-runner2${tag}`, `${v} runner at zoom ${zoom}`, 50, 0, 'runner', { x: 40, y: 140, width: 1200, height: 520 });
    }
  }
  // The runner live: nothing held, allies and raiders walk, fight and bite; the camera keeps the casting mage in frame.
  // Real speed records one frame every four ticks (15 fps plays 1:1); slow motion one a tick from the runner's wind-up.
  if (wants('live')) {
    const liveArea = { x: 50, y: 150, width: 1700, height: 640 };
    const liveStage = (tier) => page.evaluate((tier) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
      m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false, kindUpgrades: true });
      t.folk.splice(0, t.folk.length, odin);
      t.beasts.length = 0;
      odin.position = { x: mid.x - 1.2, y: mid.y + 1.2 };
      odin.path = [];
      let p = null;
      for (let i = 0; i < 400 && !p; ++i) {
        const q = m.sprouts.makeSprout(t, i % 3, mid, 'mage');
        if (m.varieties.varietyOf(t, q) === 'fire') p = q;
        else t.folk.splice(t.folk.indexOf(q), 1);
      }
      p.level = tier;
      p.position = { ...mid };
      ++p.lookRevision;
      window.mage = p;
      // Along the run is (+1, -1) in tiles, across it (+1, +1).
      const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
      const allies = [['warrior', 0.9, -0.7], ['warrior', 1.0, 0.7], ['archer', -0.4, -1.1], ['archer', -0.4, 1.1], ['warrior', 0.6, 0]];
      for (const [kind, along, across] of allies) {
        const q = m.sprouts.makeSprout(t, Math.floor(along * 10) & 3, mid, kind);
        q.position = at(along, across);
      }
      const foes = m.monsters.sendRanks(t, 0, Array.from({ length: 12 }, () => m.combat.MonsterRank.Grunt));
      foes.forEach((f, i) => {
        f.position = at(3.2 + (i % 4) * 0.6, (Math.floor(i / 4) - 1) * 0.8 + ((i * 7) % 5 - 2) * 0.1);
        f.path = [];
        f.health = 60;
      });
      window.foes = foes;
      for (const q of t.folk) if (q !== odin) { q.activity = m.person.Activity.Fighting; q.ready = t.time + 0.2; }
      m.perks.refreshPerks(t);
      window.liveCam = null;
    }, tier);
    /** Ticks with nothing held or cleared; the camera eases to keep the mage and the whole run in frame. */
    const liveStep = (ticks) => page.evaluate((ticks) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
      for (let k = 0; k < ticks; ++k) t.advance(1 / 60);
      g.unitSeconds += ticks / 60;
      const want = m.geometry.project(mage.position.x + 2.3 / Math.SQRT2, mage.position.y - 2.3 / Math.SQRT2);
      window.liveCam = liveCam ? { x: liveCam.x + (want.x - liveCam.x) * 0.15, y: liveCam.y + (want.y - liveCam.y) * 0.15 } : want;
      g.camera.zoom = g.zoomGoal = 5;
      g.camera.x = liveCam.x;
      g.camera.y = liveCam.y;
      goldfantasy.host.render((window.clock += ticks / 60));
      // The simulator's results sheet opens once a fight is decided and would cover the run's end: shut it.
      const sheet = goldfantasy.app.combatControls;
      if (sheet?.results) {
        sheet.results = false;
        goldfantasy.host.render(window.clock);
      }
      const cast = m.skills.castOf(t, mage);
      const pose = (q) => [q.swing ? 'S' : '', q.path?.length ? 'W' : '', Math.round(q.position.x * 100), Math.round(q.position.y * 100)].join('');
      return { act: cast ? cast.skill : mage.swing ? 'bolt' : '', mage: pose(mage), folk: t.folk.filter((q) => q !== odin).map(pose).join(' '),
        foes: foes.filter((f) => f.health > 0).length, alive: t.folk.length - 1 };
    }, ticks);
    async function liveStrip(name, label, frames, ticks, preroll) {
      const files = [], acts = [];
      for (let i = 0; i < preroll; ++i) await liveStep(1);
      for (let i = 0; i < frames; ++i) {
        const s = await liveStep(ticks);
        acts.push(JSON.stringify(s));
        const file = `${name}-${String(i).padStart(3, '0')}.png`;
        await page.screenshot({ path: resolve(out, file), clip: liveArea });
        files.push(file);
      }
      strips.push({ name, label, files, acts });
    }
    for (const tier of [2, 3]) {
      await liveStage(tier);
      await liveStrip(`live-t${tier}`, `fire mage tier ${tier}, real speed (4 ticks a frame, 15 fps)`, 165, 4, 0);
    }
    // Slow motion: from a quarter second before the runner's wind-up, one frame a tick. While it waits for the cast the
    // last quarter second of drawings is kept, so the strip opens on the stand before the hurl.
    for (const tier of [2, 3]) {
      await liveStage(tier);
      const name = `live-t${tier}-slow`, kept = [];
      for (let i = 0; i < 900; ++i) {
        const s = await liveStep(1);
        kept.push({ s, png: await page.screenshot({ clip: liveArea }) });
        if (kept.length > 15) kept.shift();
        if (s.act === 'runner') break;
      }
      const files = [], acts = [];
      for (let i = 0; i < kept.length + 165; ++i) {
        const { s, png } = i < kept.length ? kept[i] : { s: await liveStep(1), png: await page.screenshot({ clip: liveArea }) };
        const file = `${name}-${String(i).padStart(3, '0')}.png`;
        await writeFile(resolve(out, file), png);
        files.push(file);
        acts.push(JSON.stringify(s));
      }
      strips.push({ name, label: `fire mage tier ${tier}, slow motion (1 tick a frame, 15 fps = 1/4 speed)`, files, acts });
    }
  }
  // Deaths: raiders that fall to the mage's bolts (plain kills) and to Odin's thrust and merged warriors (heavy kills).
  if (wants('deaths')) {
    await stage('fire', 1, false, 0, 1, true);
    await page.evaluate(() => {
      const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town;
      for (let i = 0; i < 3; ++i) {
        const w = m.sprouts.makeSprout(t, i, mid, 'warrior');
        w.level = 2 + (i % 2);
        w.position = { x: mid.x + 1.6 + i * 0.4, y: mid.y - 1.2 - i * 0.4 };
        ++w.lookRevision;
        w.activity = m.person.Activity.Fighting;
        w.ready = t.time + 0.1;
      }
    });
    await view(5, 1.6, -1.6);
    await strip('deaths', 'raiders falling to plain and heavy blows', 40);
    await view(2.6, 1.6, -1.6);
    await strip('deaths-wide', 'the same, zoomed out', 24);
  }
  // The launch: close up, a plain bolt and a hurled skill leave the staff's head, both facings, every tier.
  const launchTiers = process.env.TIERS ? process.env.TIERS.split(',').map(Number) : [1, 2, 3];
  if (wants('launch'))
    for (const side of [1, -1])
      for (const tier of launchTiers) {
        await stage('fire', tier, tier === 3, 0, side, false, true);
        if (side < 0) await page.evaluate(() => { for (const f of foes) f.position = { x: 2 * mid.x - f.position.x, y: 2 * mid.y - f.position.y }; });
        await view(6, side * 0.7, -side * 0.7);
        const name = `launch-${side > 0 ? 'right' : 'left'}-t${tier}`;
        await strip(name, `staff launch, tier ${tier}, facing ${side > 0 ? 'right' : 'left'}`, 36, 0, tier === 3 ? 'missiles' : 'bolt', { x: 240, y: 180, width: 800, height: 400 });
      }
  if (!wants('crowd')) {
    await writeFile(resolve(out, 'strips.json'), JSON.stringify({ strips, errors }, null, 1));
    console.log(JSON.stringify({ count: strips.length, errors }));
    for (const s of strips) console.log(s.name, [...new Set(s.acts)].join(' | '));
    process.exitCode = 0;
  }
  // A crowd: forty more of the kinds against forty more raiders, at the widest zoom and at zoom 4.
  if (wants('crowd')) {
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
  }
} finally {
  await browser?.close();
  await server.close();
}
