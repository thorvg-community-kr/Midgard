// The road tool in the real app: a new game on seed 5, Roads chosen, a tent; strokes dragged with the mouse from the
// tent, from the fire and on free ground. Prints what the tool says and whether a road was staked.
//   node studies/road-finish/stake.browser.mjs
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.frameNo = 1; window.frame = () => goldfantasy.host.render(++window.frameNo / 60); });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.frame(); }, n);
  await frames(30);
  const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
  await frames(30);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { window.frame(); return !!goldfantasy.app.gameSession?.game && goldfantasy.app.current === 'Game'; }, undefined, { polling: 10, timeout: 60000 });
  await frames(120);
  const info = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, town = g.town;
    const { Structure } = await import('/packages/engine/src/building-catalog.ts');
    const { odinOf } = await import('/packages/engine/src/odin-player.ts');
    town.told.push('perk:set:roads');
    const odin = odinOf(town);
    const s = town.buildingSite(Structure.Tent, { x: odin.position.x + 3, y: odin.position.y + 1 }, 0);
    town.place(Structure.Tent, s.spot.center, s.spot.angle);
    const tent = town.buildings().at(-1); tent.progress = 1;
    const { makeSprout, TreeSpecies } = await import('/packages/engine/src/sprouts.ts');
    for (let i = 0; i < 5; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable({ x: tent.center.x + 2, y: tent.center.y + 1 + i * 0.3 }), 'worker');
    g.zoomGoal = 2.6; g.camera.zoom = 2.6;
    return { tent: tent.center, fire: town.buildings()[0].center, odin: odin.position, buildings: town.buildings().map((b) => b.kind) };
  });
  console.log(JSON.stringify(info));
  await frames(60);
  const stroke = async (name, from, to) => {
    await page.evaluate(async () => { const { Tool } = await import('/packages/engine/src/game-tools.ts'); goldfantasy.app.gameSession.game.selectTool(Tool.Road); });
    await frames(5);
    const [a, b] = await page.evaluate(([f, t]) => { const g = goldfantasy.app.gameSession.game; return [g.toScreen(f), g.toScreen(t)]; }, [from, to]);
    const before = await page.evaluate(() => goldfantasy.app.gameSession.game.town.roads().roads().length);
    await page.mouse.move(a.x, a.y); await frames(2);
    await page.mouse.down(); await frames(2);
    for (let i = 1; i <= 20; ++i) { await page.mouse.move(a.x + (b.x - a.x) * i / 20, a.y + (b.y - a.y) * i / 20); await frames(1); }
    const mid = await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; return { problem: g.current?.problem, valid: g.current?.preview?.valid, tool: g.tool, press: !!g.roadPress }; });
    await page.mouse.up(); await frames(3);
    const after = await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; return { roads: g.town.roads().roads().length, status: g.status, tool: g.tool }; });
    console.log(name, 'screen', a, b, 'while drawing', JSON.stringify(mid), 'after', JSON.stringify(after), 'staked', after.roads > before);
  };
  console.log('controls at foot', await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls?.filter((c) => c.bounds.y + c.bounds.h > 500).map((c) => c.id + ' ' + JSON.stringify(c.bounds)).join('\n')));
  await stroke('from tent', info.tent, { x: info.tent.x + 4, y: info.tent.y - 2 });
  await stroke('free', { x: info.odin.x + 3, y: info.odin.y - 3 }, { x: info.odin.x + 6, y: info.odin.y - 5 });
  await stroke('from road', { x: info.odin.x + 4.5, y: info.odin.y - 4 }, { x: info.odin.x + 4, y: info.odin.y - 8 });
  await stroke('to tent', { x: info.tent.x - 4, y: info.tent.y - 2 }, info.tent);
  for (let k = 0; k < 6; ++k) {
    const st = await page.evaluate(() => { const g = goldfantasy.app.gameSession.game, t = g.town; for (let i = 0; i < 1200; ++i) t.advance(1 / 60);
      return { time: t.time.toFixed(0), roads: t.roads().roads().map((r) => r.built.toFixed(2) + (g.town.roadReady(r.id) ? '' : '(not ready)')).join(' '), acts: t.folk.map((p) => p.activity).join(',') }; });
    console.log(JSON.stringify(st));
  }
} finally { await browser?.close(); await server.close(); }
