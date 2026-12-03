// Footprint trails in lying snow, in the real app on the brow map (seed 5, the frost's step): 40 tree children of every
// kind and 80 raiders closing on them over the snow, Odin among them. Shots of the trails on a desktop and a phone, and
// the frame's cost (host.render with gl.finish, driven at 60 Hz) while the crowd walks and fights, for one or two
// trees of the source (`--roots BEFORE,AFTER`, taken in turn `--repeat` times).
//   node studies/snow-trails/capture.browser.mjs [--roots BEFORE,AFTER] [--out DIR] [--frames 300] [--repeat 2]
//       [--children 40] [--raiders 80] [--views desk,phone]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const roots = arg('roots', '.').split(',').map((r) => resolve(r));
const sides = roots.length === 2 ? ['before', 'after'] : ['after'];
const out = resolve(arg('out', 'artifacts/refactor/snow-trails'));
const frameCount = Number(arg('frames', 300)), repeat = Number(arg('repeat', 2));
const children = Number(arg('children', 40)), raiders = Number(arg('raiders', 80));
const viewNames = arg('views', 'desk,phone').split(',');
const views = {
  desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};
await mkdir(out, { recursive: true });
const servers = await Promise.all(roots.map((r) => createServer({ root: r, configFile: resolve(r, 'vite.config.ts'), cacheDir: resolve(r, '.vite-snow'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } })));
let browser;
const shots = [], costs = [];
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
try {
  for (const s of servers) await listenLocal(s);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (let round = 0; round < repeat; ++round)
    for (const viewName of viewNames)
      for (let k = 0; k < roots.length; ++k) {
        const side = sides[k], context = await browser.newContext(views[viewName]);
        await context.addInitScript(() => {
          localStorage.setItem('midgard.guide', JSON.stringify({ focus: false, cards: false }));
          localStorage.setItem('midgard.experiments', JSON.stringify({ arena: true, bosses: false, merge: false }));
        });
        const page = await context.newPage();
        page.on('pageerror', (e) => console.log('page error', e.message));
        await page.goto(`http://127.0.0.1:${servers[k].httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
        await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
        const frames = (n, dt = 1 / 60) => page.evaluate(({ n, dt }) => {
          for (let i = 0; i < n; i++) {
            window.keepUp?.();
            goldfantasy.host.render((window.clock += dt));
          }
        }, { n, dt });
        await frames(4, 0.16);
        const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
        if (viewName === 'phone') await page.touchscreen.tap(start.x + start.w / 2, start.y + start.h / 2);
        else await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
        await frames(8, 0.16);
        await page.keyboard.press('Escape');
        await frames(40, 0.16);
        // Into the day's light: the dawn of a frost day, the opening's card taken, the stream off.
        await page.evaluate(async () => {
          const g = goldfantasy.app.gameSession.game, t = g.town;
          const [raids, exp, rounds, perks] = await Promise.all([
            import('/packages/engine/src/raid-progression.ts'), import('/packages/engine/src/experiments.ts'),
            import('/packages/engine/src/raid-rounds.ts'), import('/packages/engine/src/odin-perks.ts'),
          ]);
          raids.setInvasionDials({ stream: false });
          exp.setExperiments({ ...exp.experimentDefaults(), steps: true, merge: false, bosses: false });
          t.told.push('round:3', 'aesir-later:9');
          rounds.callRound(t);
          perks.takeOffered(t, 0);
          // The snow lies whole, whatever the step's weather would lay.
          const sky = t.weather(), settle = sky.settle.bind(sky);
          sky.settle = () => settle(1);
          g.paused = false;
        });
        await frames(900, 1 / 30);
        await page.evaluate(async ({ children, raiders }) => {
          const g = goldfantasy.app.gameSession.game, t = g.town;
          const [area, raids, monsters, events, exp, sprouts, identity] = await Promise.all([
            import('/packages/engine/src/play-area.ts'), import('/packages/engine/src/raid-progression.ts'),
            import('/packages/engine/src/town-monsters.ts'), import('/packages/engine/src/combat-events.ts'),
            import('/packages/engine/src/experiments.ts'), import('/packages/engine/src/sprouts.ts'),
            import('/packages/engine/src/odin-identity.ts'),
          ]);
          const map = t.world, a = area.playArea(map), open = t.home.open ?? t.grid, camp = map.camp();
          const way = a.entries[a.way >= 0 ? a.way : 0], gate = way.gate;
          const mid = { x: (camp.x * 2 + gate.x) / 3, y: (camp.y * 2 + gate.y) / 3 };
          const dx = gate.x - camp.x, dy = gate.y - camp.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
          const o = identity.odinOf(t);
          o.position = t.grid.nearestWalkable(mid); o.path = [];
          const kinds = ['warrior', 'archer', 'warrior', 'mage', 'worker', 'warrior', 'archer', 'worker'];
          for (let i = 0; i < children; ++i) {
            const r = 1.5 + 0.45 * Math.sqrt(i);
            sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable({ x: mid.x - ux * 3 + Math.cos(i * 2.4) * r, y: mid.y - uy * 3 + Math.sin(i * 2.4) * r }), kinds[i % kinds.length]);
          }
          const R = events.MonsterRank, mix = [R.Swarmer, R.Grunt, R.Swarmer, R.Brute, R.Swarmer, R.Grunt, R.Spitter, R.Swarmer];
          window.foeAt = { x: mid.x + ux * 9, y: mid.y + uy * 9 };
          const place = (list) => list.forEach((b, i) => {
            const r = 0.6 * Math.sqrt(i + 1);
            b.position = open.nearestWalkable({ x: window.foeAt.x + Math.cos(i * 2.4) * r, y: window.foeAt.y + Math.sin(i * 2.4) * r });
            b.path = []; b.bornAt = -1; b.home = { ...b.position };
          });
          place(monsters.sendRanks(t, a.way >= 0 ? a.way : 0, Array.from({ length: raiders }, (_, i) => mix[i % mix.length])));
          window.send = (n) => place(monsters.sendRanks(t, a.way >= 0 ? a.way : 0, Array.from({ length: n }, (_, i) => mix[i % mix.length])));
          window.keepUp = () => {
            for (const u of t.folk) { if (u.health < 0.6) u.health = 1; u.downedAt = -1; }
          };
          window.topUp = () => {
            const alive = t.beasts.filter((b) => b.health > 0 && b.raider).length;
            if (alive < raiders) window.send(Math.min(16, raiders - alive));
          };
          g.paused = false;
          g.speed = 1;
          g.camera.zoom = 3.5;
        }, { children, raiders });
        await frames(30);
        await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; g.zoomGoal = -1; g.camera.zoom = 3.5; });
        const shot = async (name, label) => {
          const file = `${name}-${viewName}-${side}.png`;
          await page.screenshot({ path: resolve(out, file) });
          shots.push({ file, label, side, view: viewName });
        };
        // The crowd closes over the snow: the trails it leaves.
        await frames(240);
        if (round === 0) await shot('closing', 'The crowd closing over the snow, 4 s in');
        await frames(150);
        if (round === 0) await shot('meeting', 'The two sides meeting, 6.5 s in');
        // The cost while they fight and fresh raiders keep walking in.
        const { times, prints } = await page.evaluate(async (n) => {
          const trails = await import('/packages/native-renderer/src/snow-trails.ts').catch(() => null);
          const lying = () => trails?.printsLying?.(goldfantasy.app.gameSession.game.renderer) ?? -1, prints = [];
          const gl = goldfantasy.host.world.element.getContext('webgl2'), list = [];
          for (let i = 0; i < n; i++) {
            if (i % 30 === 0) window.topUp();
            window.keepUp();
            const t0 = performance.now();
            goldfantasy.host.render((window.clock += 1 / 60));
            gl.finish();
            list.push(performance.now() - t0);
            if (i % 30 === 0) prints.push(lying());
          }
          return { times: list, prints: Math.max(...prints) };
        }, frameCount);
        if (round === 0) await shot('fight', 'Fighting with fresh raiders walking in, 11.5 s in');
        costs.push({ side, view: viewName, round, median: quantile(times, 0.5), p95: quantile(times, 0.95), p99: quantile(times, 0.99), prints });
        console.log(side, viewName, round, costs.at(-1));
        await context.close();
      }
  const summary = {};
  for (const c of costs) {
    const key = `${c.view}-${c.side}`;
    (summary[key] ??= []).push(c);
  }
  const table = Object.fromEntries(Object.entries(summary).map(([k, list]) => [k, {
    median: +quantile(list.map((c) => c.median), 0.5).toFixed(2),
    p95: +quantile(list.map((c) => c.p95), 0.5).toFixed(2),
    p99: +quantile(list.map((c) => c.p99), 0.5).toFixed(2),
    runs: list.map((c) => [+c.median.toFixed(2), +c.p95.toFixed(2)]),
  }]));
  console.log(JSON.stringify(table, null, 1));
  await writeFile(resolve(out, 'shots.json'), JSON.stringify(shots, null, 2));
  await writeFile(resolve(out, 'costs.json'), JSON.stringify({ costs, table }, null, 2));
} finally {
  await browser?.close();
  for (const s of servers) await s.close();
}
