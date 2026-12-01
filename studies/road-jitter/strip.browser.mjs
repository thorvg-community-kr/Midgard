// Frames of a road crew in the real app: a new game on seed 5, a tent at the camp, workers and a road staked from it
// (as `crew.ts` stages it). The crew is worked fast to `--at` seconds, then drawn at 60 frames a second; every third
// frame is cut round `--who` (a worker's id) into DIR, and each frame's facing of every worker is written to DIR/log.json.
//   node studies/road-jitter/strip.browser.mjs DIR [--workers=3] [--tiles=14] [--dir=-1,1] [--at=49] [--who=1]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  flag = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d,
  out = resolve(args.find((a) => !a.startsWith('--'))),
  opts = { workers: +flag('workers', 3), tiles: +flag('tiles', 14), dir: flag('dir', '-1,1').split(',').map(Number), at: +flag('at', 49), who: +flag('who', 1) };
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 2 })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    goldfantasy.host.stop();
    window.frameNo = Math.ceil((goldfantasy.app.lastFrame || 0) * 60) + 1;
    window.frame = () => goldfantasy.host.render((window.t = ++window.frameNo / 60));
  });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.frame(); }, n);
  await frames(30);
  const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
  await frames(30);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { window.frame(); return !!goldfantasy.app.gameSession?.game && goldfantasy.app.current === 'Game'; }, undefined, { polling: 10, timeout: 60000 });
  await frames(120);
  await page.mouse.move(950, 595);
  const staged = await page.evaluate(async (o) => {
    const g = goldfantasy.app.gameSession.game, town = g.town;
    const imp = (m) => import(`/packages/engine/src/${m}.ts`);
    const [{ Building }, { Resources, Structure }, geo, { makeSprout, TreeSpecies }, { sharpAnchor }, { setInvasionDials }, { odinOf }] =
      await Promise.all(['town-models', 'building-catalog', 'geometry', 'sprouts', 'road-network', 'raid-progression', 'odin-player'].map(imp));
    const { add, point } = geo;
    setInvasionDials({ stream: false });
    town.beasts = [];
    town.monsters.length = 0;
    town.told.push('perk:set:campfire', 'perk:set:roads');
    const camp = town.world.camp(), odin = odinOf(town);
    const tent = new Building(town.nextId++, Structure.Tent, town.grid.nearestWalkable(camp), 0, 0);
    tent.village = 0;
    tent.progress = 1;
    town.placed.push(tent);
    ++town.changes;
    Object.assign(town.stock(0), new Resources(400, 200, 200, 200, 0, 200, 50, 50));
    const door = tent.door(), len = Math.hypot(o.dir[0], o.dir[1]), hx = o.dir[0] / len, hy = o.dir[1] / len;
    odin.position = town.grid.nearestWalkable(add(door, point(-hx * 2, -hy * 2)));
    odin.path = [];
    const crew = [];
    for (let i = 0; i < o.workers; ++i) crew.push(makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(add(door, point(Math.cos(i) * 1.5, Math.sin(i) * 1.5))), 'worker'));
    town.tick(0);
    const ok = town.buildRoad([sharpAnchor(add(door, point(hx * 0.6, hy * 0.6))), sharpAnchor(add(door, point(hx * o.tiles, hy * o.tiles)))]);
    window.crew = crew;
    window.road = town.roads().roads().at(-1);
    const start = town.time;
    while (town.time < start + o.at - 40 / 60) town.advance(1 / 60);
    return { ok, ids: crew.map((p) => p.id), built: window.road.built };
  }, opts);
  console.log('staged', JSON.stringify(staged));
  await page.evaluate(() => { const g = goldfantasy.app.gameSession.game, t = g.town, odin = t.folk.find((p) => p.race !== window.crew[0].race) ?? t.folk[0], at = window.crew[0].position; odin.path = []; odin.position = t.grid.nearestWalkable({ x: at.x + 1.3, y: at.y + 1.3 }); g.zoomGoal = 3.2; g.camera.zoom = 3.2; });
  await frames(40);
  const sprite = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, r = g.renderer;
    const map = r.sprouts ?? r.state?.sprouts ?? r.s?.sprouts;
    window.spriteOf = (id) => { if (!map) return null; for (const [k, v] of map) if ((typeof k === 'number' ? k : k?.id) === id) return v; return null; };
    return !!map;
  });
  console.log('sprite facing readable:', sprite);
  const log = [];
  for (let i = 0; i < 48; i++) {
    const rec = await page.evaluate(({ who, i }) => {
      window.frame();
      const g = goldfantasy.app.gameSession.game, town = g.town;
      const p = window.crew[who - 1] ?? window.crew[0];
      const pos = { ...p.position };
      return {
        i,
        t: town.time,
        crew: window.crew.map((q) => ({ id: q.id, x: q.position.x, y: q.position.y, path: q.path.length, act: q.activity, side: window.spriteOf(q.id)?.facing?.side ?? null })),
        pos,
      };
    }, { who: opts.who, i });
    log.push(rec);
    if (i % 3 === 0) {
      const at = await page.evaluate((pos) => {
        const g = goldfantasy.app.gameSession.game;
        return g.toScreen(pos);
      }, rec.pos);
      await page.screenshot({ path: resolve(out, `f${String(i).padStart(2, '0')}.png`), clip: { x: Math.max(0, at.x - 90), y: Math.max(0, at.y - 130), width: 180, height: 170 } });
    }
  }
  await page.screenshot({ path: resolve(out, 'view.png') });
  await writeFile(resolve(out, 'log.json'), JSON.stringify({ opts, staged, log }));
  if (errors.length) console.log('page errors', errors.slice(0, 3));
} finally {
  await browser?.close();
  await server.close();
}
