// A run's dust and wisps (`run-dust.ts`) in the real app, on the Combat Simulator's field: tree children running (as
// to a fight or their place) and a group of raiders rushing in, of the thought (day 2, grass), the frost (day 5, snow)
// and the fire (day 8), as strips on twos at a close zoom and at the usual zoom, on a desktop and a phone.
//   node studies/run-dust/capture.browser.mjs [--out DIR] [--only desk|phone] [--days 2,5,8]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  out = resolve(opt('out', '/tmp/claude-1000/s/555682106192/scratchpad/run-dust')),
  only = opt('only', ''),
  days = opt('days', '2,5,8').split(',').map(Number);
await mkdir(out, { recursive: true });
const views = {
  desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, normal: 3, close: 5.5 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, normal: 2.2, close: 4.5 },
};
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-rundust'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const sets = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [viewName, { normal, close, ...options }] of Object.entries(views)) {
    if (only && only !== viewName) continue;
    const page = await browser.newPage(options);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
    const session = () => page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
    await session();
    await page.evaluate(async () => {
      goldfantasy.host.stop();
      window.clock = 100;
      window.m = {
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        monsters: await import('/packages/engine/src/town-monsters.ts'),
        combat: await import('/packages/engine/src/combat-events.ts'),
        exp: await import('/packages/engine/src/experiments.ts'),
        geometry: await import('/packages/engine/src/geometry.ts'),
        rush: await import('/packages/engine/src/raider-rush.ts'),
        raids: await import('/packages/engine/src/raid-progression.ts'),
        run: await import('/packages/engine/src/sprout-run.ts'),
      };
      // Nobody ends a run by coming near: the strip sees the whole run.
      m.raids.siegeRaids.rushNear = 0;
    });
    let ground = 'grass';
    for (const day of days) {
      const want = day >= 4 && day <= 6 ? 'snow' : 'grass';
      if (want !== ground) {
        // A field of snow: the simulator's setup changed, its field built again.
        await page.evaluate((want) => { const a = goldfantasy.app; a.combatSetup = { ...a.combatSetup, ground: want }; a.requested = 'CombatSimulator'; goldfantasy.host.render((window.clock += 1 / 60)); }, want);
        await session();
        for (let i = 0; i < 10; i++) await page.evaluate(() => goldfantasy.host.render((window.clock += 1 / 60)));
        ground = want;
      }
      for (const scene of ['children', 'horde']) {
        if (scene === 'children' && day !== days[0]) continue;
        // Runners in a cluster at one end of the field, running to the far end; the view fixed on their way.
        await page.evaluate(({ day, scene }) => {
          const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town, R = m.combat.MonsterRank;
          g.paused = true;
          m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
          t.told = t.told.filter((e) => !e.startsWith('round:'));
          t.told.push(`round:${day}`);
          const odin = t.folk.find((p) => p.name === 'Odin');
          t.folk.splice(0, t.folk.length, odin);
          t.beasts.length = 0;
          const mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
          const at = (along, across) => t.grid.nearestWalkable({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
          window.runners = [];
          if (scene === 'children') {
            odin.position = at(30, 30);
            for (let i = 0; i < 8; ++i) {
              const p = m.sprouts.makeSprout(t, i % 3, mid, ['warrior', 'archer', 'mage', 'worker'][i % 4]);
              p.position = at(-9 + (i % 3) * 0.6, (i - 3.5) * 0.7);
              runners.push(p);
            }
            t.orderMove(runners.map((p) => p.id), at(12, 0));
          } else {
            odin.position = at(14, 0);
            const ranks = [R.Grunt, R.Swarmer, R.Swarmer, R.Grunt, R.Brute, R.Swarmer, R.Spitter, R.Grunt, R.Swarmer, R.Grunt, R.Swarmer, R.Brute];
            for (let i = 0; i < 30; ++i) {
              const [f] = m.monsters.sendRanks(t, 0, [ranks[i % ranks.length]], true);
              if (!f) break;
              f.position = at(-12 - (i % 5) * 0.9 - (i * 0.37) % 1, (i % 6 - 2.5) * 0.8 + ((i * 0.61) % 1 - 0.5) * 0.4);
              f.path = [at(16, (i % 6 - 2.5) * 0.8)];
              f.health = 1e4;
              m.rush.setOutRunning(f, t.time);
              runners.push(f);
            }
          }
          window.odinAt = { ...odin.position };
          window.odin = odin;
        }, { day, scene });
        const stepWorld = (ticks) => page.evaluate((ticks) => {
          const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
          for (let k = 0; k < ticks; ++k) {
            odin.position = { ...odinAt };
            odin.health = 1;
            odin.path = [];
            for (const p of runners) if (t.folk.includes(p)) { m.run.noteFight(t, p); p.health = 1; }
            t.advance(1 / 60);
          }
          game.unitSeconds += ticks / 60;
          for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
          goldfantasy.host.render((window.clock += ticks / 60));
          const alive = runners.filter((p) => p.health > 0);
          const c = alive.reduce((a, p) => ({ x: a.x + p.position.x / alive.length, y: a.y + p.position.y / alive.length }), { x: 0, y: 0 });
          return { c, rushing: runners.filter((p) => m.rush.rushing(p)).length };
        }, ticks);
        const view = (zoom, c) => page.evaluate(({ zoom, c }) => {
          const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(c.x, c.y);
          g.camera.zoom = zoom;
          g.zoomGoal = zoom;
          g.camera.x = p.x;
          g.camera.y = p.y - 8;
        }, { zoom, c });
        for (const [label, zoom] of [['close', close], ['normal', normal]]) {
          let state = await stepWorld(30);
          // The view leads the runners a little, so they run into it.
          await view(zoom, { x: state.c.x + 1.4, y: state.c.y - 1.4 });
          const files = [];
          for (let i = 0; i < (label === 'close' ? 14 : 10); ++i) {
            state = await stepWorld(2);
            const file = `${viewName}-d${day}-${scene}-${label}-${String(i).padStart(2, '0')}.png`;
            await page.screenshot({ path: resolve(out, file) });
            files.push(file);
          }
          sets.push({ view: viewName, day, name: `${scene} ${label}`, zoom, note: `${ground}; raiders rushing ${state.rushing}`, files });
        }
      }
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'sets.json'), JSON.stringify({ sets, errors }, null, 1));
const cells = sets.map((s) => `<section><h2>${s.view} · day ${s.day} · ${s.name} · zoom ${s.zoom}</h2><p>${s.note}</p><div class="row">${s.files
  .map((f) => `<figure><img src="${f}" loading="lazy"><figcaption>${f}</figcaption></figure>`).join('')}</div></section>`).join('');
await writeFile(resolve(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Run dust</title><style>
body{background:#1c1d2b;color:#eee;font:14px sans-serif;margin:16px}h2{margin:24px 0 4px}.row{display:flex;flex-wrap:wrap;gap:6px}
figure{margin:0}img{max-width:460px;display:block}figcaption{font-size:11px;color:#aaa}</style>
<h1>A run's dust and wisps</h1><p>Frames on twos (1/30 s apart), on the Combat Simulator's field. Day 2 the thought on grass, day 5 the frost on snow, day 8 the fire. Errors: ${errors.length}</p>${cells}`);
console.log(`${sets.length} sets, ${errors.length} errors → ${out}/index.html`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
