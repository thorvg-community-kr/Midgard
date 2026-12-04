// The common raiders' skills (`foe-skills.ts`, pictured by `foe-skill-fx.ts`) on the Combat Simulator's field in the
// real app: for each family (the thought on day 2, the frost on day 5, the fire on day 8) and each skill a few raiders
// of that skill against a held line of tree children and Odin, frame by frame on twos, and a mixed fight at the usual
// zoom on a desktop and a phone. Cooldowns are cut short so every skill shows within the strip.
//   node studies/foe-skills/capture.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : '/tmp/claude-1000/s/555682106192/scratchpad/foe-skills');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-foeskills'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const shots = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const views = {
    desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  };
  for (const [viewName, options] of Object.entries(views)) {
    const page = await browser.newPage(options);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
    await page.evaluate(async () => {
      goldfantasy.host.stop();
      window.clock = 100;
      window.m = {
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        person: await import('/packages/engine/src/person.ts'),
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
    /** Tree children in a line with Odin at its end, and raiders of `day`'s family of the wanted kind facing them. */
    const stage = (day, kind, count) => page.evaluate(({ day, kind, count }) => {
      const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town, S = m.steps, R = m.combat.MonsterRank;
      m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
      t.told = t.told.filter((e) => !e.startsWith('round:'));
      t.told.push(`round:${day}`);
      t.folk.splice(0, t.folk.length, odin);
      t.beasts.length = 0;
      const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
      odin.position = at(-1.6, 0);
      odin.path = [];
      for (let i = 0; i < 6; ++i) m.sprouts.makeSprout(t, i % 3, mid, i % 2 ? 'warrior' : 'worker').position = at(-0.6 + (i % 2) * 0.4, (i - 2.5) * 0.55);
      const K = m.skills.FoeSkill, R2 = R;
      Object.assign(m.skills.foeSkillRules.cooldown, { least: 0.4, most: 1.2 });
      m.skills.foeSkillRules.earlySlow = 1;
      const want = kind === 'mixed' ? null : K[kind];
      const ranks = { Slam: R.Brute, FrostStomp: R.Brute, MagmaStomp: R.Brute, TripleSpit: R.Spitter, FireArrow: R.Spitter, IceArrow: R.Spitter };
      const foes = [];
      for (let tries = 0; foes.length < count && tries < 200; ++tries) {
        const r = want === null ? [R.Grunt, R.Swarmer, R.Brute, R.Spitter][foes.length % 4] : ranks[kind] ?? [R.Grunt, R.Swarmer, R.Stalker][tries % 3];
        const [f] = m.monsters.sendRanks(t, 0, [r]);
        if (!f) break;
        // The thought's kinds go by their place's kind: a hound's cave, a dead one's barrow, a flitter's gate, a creeper's ruin.
        const lairOf = { Pounce: 0, Charge: 1, Dive: 2, Split: 3 }[kind];
        if (day < 4 && lairOf !== undefined) {
          const places = t.map().dungeons();
          let i = places.findIndex((d) => d.kind === lairOf);
          // The simulator's field may hold no such place: a stand-in, retired, only for the creature's kind.
          if (i < 0) i = places.push({ name: 'stand-in', kind: lairOf, origin: { x: 0, y: 0 }, discovered: true, retired: true }) - 1;
          f.lair = i;
        }
        if (want !== null && m.skills.foeSkillOf(t, f) !== want) { t.beasts.splice(t.beasts.indexOf(f), 1); continue; }
        foes.push(f);
      }
      const far = { Charge: 3, Pounce: 3, Dive: 2.4, TripleSpit: 3, FireArrow: 3, IceArrow: 3 };
      foes.forEach((f, i) => {
        f.position = at(-0.2 + (far[kind] ?? (f.rank === R.Spitter ? 3 : 0.55)) + (i % 2) * 0.3, (i - (foes.length - 1) / 2) * 0.8);
        f.path = [];
        if (kind !== 'Revive') f.health = 1e4;
        if (kind === 'Split') f.bornAt = t.time - 9.5 + i * 0.4;
        f.ready = t.time + 0.1 + i * 0.13;
      });
      window.foes = foes;
      window.fell = undefined;
      window.line = t.folk.filter((q) => q !== odin).map((q) => ({ q, at: { ...q.position } }));
      window.odinAt = { ...odin.position };
      return foes.map((f) => S.foeLook(t, f)).map((l) => `${l.body}/${l.arms}`).join(' ');
    }, { day, kind, count });
    const view = (zoom) => page.evaluate((zoom) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(mid.x, mid.y);
      g.camera.zoom = zoom;
      g.zoomGoal = zoom;
      g.camera.x = p.x;
      g.camera.y = p.y - 10;
    }, zoom);
    /** One drawing on twos: Odin's side held whole on its ground, the raiders free to strike. */
    const step = (ticks = 2) => page.evaluate((ticks) => {
      const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
      for (let k = 0; k < ticks; ++k) {
        for (const { q, at } of line) { q.position = { ...at }; q.health = 1; q.path = []; }
        odin.position = { ...odinAt };
        odin.health = 1;
        odin.path = [];
        t.advance(1 / 60);
      }
      // A skeleton of the strip is felled once its line has had a moment: it falls into its bones and stands again.
      if (window.fell === undefined) window.fell = t.time;
      for (const f of foes) if (f.health > 0.01 && t.time - window.fell > 0.5 && m.skills.foeSkillOf(t, f) === m.skills.FoeSkill.Revive && !f.dropped) {
        f.dropped = true;
        t.hurtCreature(f, f.health + 0.5, odin);
      }
      game.unitSeconds += ticks / 60;
      // The simulator's results sheet would stand over the field.
      for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
      goldfantasy.host.render((window.clock += ticks / 60));
      return t.hits().filter((h) => h.onPerson && h.person >= 0 && t.time - h.at < ticks / 60 + 1e-6).length;
    }, ticks);
    const families = [[2, 'thought'], [5, 'frost'], [8, 'fire']];
    const own = { thought: ['Pounce', 'Charge', 'Dive', 'Split', 'Slam', 'TripleSpit'], frost: ['Pounce', 'Revive', 'IceArrow', 'FrostStomp'], fire: ['Pounce', 'Charge', 'FireArrow', 'MagmaStomp'] };
    for (const [day, family] of families) {
      for (const [kind, count] of viewName === 'desk' ? [...own[family].map((k) => [k, 2]), ['mixed', 8]] : [['mixed', 8]]) {
        const looks = await stage(day, kind, count);
        // A strip close up for each kind; the mixed fight at the usual zoom (and a phone's).
        const strip = kind !== 'mixed';
        await view(strip ? 4.5 : viewName === 'desk' ? 2.8 : 2.2);
        for (let i = 0; i < 20; ++i) await step();
        const files = [];
        const frames = strip ? 28 : 6;
        for (let i = 0; i < frames; ++i) {
          const struck = await step(strip ? 2 : 9);
          const file = `${viewName}-${family}-${kind}-${String(i).padStart(2, '0')}.png`;
          const clip = viewName === 'desk' ? (strip ? { x: 420, y: 230, width: 600, height: 400 } : undefined) : undefined;
          await page.screenshot({ path: resolve(out, file), ...(clip ? { clip } : {}) });
          files.push({ file, struck });
        }
        shots.push({ view: viewName, family, kind, looks, files });
      }
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'shots.json'), JSON.stringify({ shots, errors }, null, 1));
const cells = shots.map((s) => `<section><h2>${s.family} · ${s.kind} · ${s.view}</h2><p>${s.looks}</p><div class="row">${s.files
  .map((f) => `<figure><img src="${f.file}" loading="lazy"><figcaption>${f.file}${f.struck ? ` · ${f.struck} struck` : ''}</figcaption></figure>`).join('')}</div></section>`).join('');
await writeFile(resolve(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Raiders' skills</title><style>
body{background:#1c1d2b;color:#eee;font:14px sans-serif;margin:16px}h2{margin:24px 0 4px}.row{display:flex;flex-wrap:wrap;gap:6px}
figure{margin:0}img{max-width:300px;display:block}figcaption{font-size:11px;color:#aaa}</style>
<h1>Common raiders' skills</h1><p>Strips are frames on twos (1/30 s apart) at zoom 4.5; mixed fights at the usual zoom. Errors: ${errors.length}</p>${cells}`);
console.log(`${shots.length} sets, ${errors.length} errors → ${out}/index.html`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
