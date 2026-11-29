// Campfires built from the menu in a new game (seed 5): the study player plays until the camp stands, then Odin
// opens the build menu, takes the Campfire and stakes three round the camp by pointer; the tree children build them.
// Frames by day and night at the usual zoom and close up, with tree children set round one fire.
// `node studies/camp/campfire.browser.mjs`; writes artifacts/refactor/opus-camp2/shots/.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve('artifacts/refactor/opus-camp2/shots');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 });
  const page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.playClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n) =>
    page.evaluate((n) => {
      for (let i = 0; i < n; i++) goldfantasy.host.render((window.playClock += 0.16));
    }, n);
  const controls = () => page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.filter((c) => c.enabled).map((c) => c.id));
  const click = async (id, menu = false) => {
    const r = await page.evaluate(({ id, menu }) => {
      const app = goldfantasy.app;
      return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
    }, { id, menu });
    if (!r) return false;
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await frames(2);
    return true;
  };
  const dismiss = async () => {
    for (let i = 0; i < 8 && (await click('guide-card/ok')); i++);
  };
  const shot = async (name, text) => {
    const file = name + '.png';
    await page.screenshot({ path: resolve(out, file) });
    shots.push({ file, label: text });
  };
  const screenOf = (world) =>
    page.evaluate(async (world) => {
      const g = goldfantasy.app.gameSession.game;
      const { project } = await import('/packages/engine/src/geometry.ts');
      return g.camera.toScreen(project(world.x, world.y), g.viewWidth, g.viewHeight);
    }, world);
  await frames(4);
  await click('new-game', true);
  await frames(8);
  await page.keyboard.press('Escape');
  await frames(30);
  await page.mouse.move(1190, 10);
  await dismiss();
  const camp = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game;
    const { startPlay } = await import('/studies/play/player.ts');
    const { Structure } = await import('/packages/engine/src/building-catalog.ts');
    const player = startPlay(g.town, g),
      t = g.town;
    const camp = () => t.placed.find((b) => b.kind === Structure.Camp && b.built());
    for (let i = 0; i < 60 * 60 * 10 && !(camp() && t.time > 60 * 6.5); i++) {
      t.advance(0.1);
      g.dispatchWork();
      if (!player.step(0.1)) break;
    }
    return camp() ? { ...camp().center } : null;
  });
  assert.ok(camp, 'The camp stands');
  await dismiss();
  // Odin stands beside the camp; the view follows him.
  const stand = (zoom, hour) =>
    page.evaluate(async ({ camp, zoom, hour }) => {
      const g = goldfantasy.app.gameSession.game,
        t = g.town,
        odin = t.folk[0];
      const { project } = await import('/packages/engine/src/geometry.ts');
      const { forgetTicks } = await import('/apps/web/src/native/presented-motion.ts');
      odin.position = t.grid.nearestWalkable({ x: camp.x + 1.2, y: camp.y + 1.6 });
      odin.path = [];
      forgetTicks(t);
      const aim = project(odin.position.x, odin.position.y);
      g.camera.x = aim.x;
      g.camera.y = aim.y - 32;
      g.camera.zoom = zoom;
      if (hour !== undefined) {
        t.editHour(hour);
        t.changes++;
      }
    }, { camp, zoom, hour });
  await stand(1.6, 11);
  await frames(3);
  await page.keyboard.press('b');
  await frames(8);
  const housing = async () => {
    for (let i = 0; i < 4 && !(await controls()).some((id) => /pick-Campfire$/.test(id)); i++) {
      if (!(await click('global/card-group-Housing'))) {
        await dismiss();
        await page.keyboard.press('b');
        await frames(6);
      }
    }
    return controls();
  };
  await shot('01-build-menu', 'The build menu once the camp stands: the groups, Housing marked New');
  const ids = await housing();
  await frames(10);
  await shot('01-build-housing', 'Housing: the Campfire beside the camp and the tent, marked New');
  const pick = ids.find((id) => /pick-Campfire$/.test(id));
  if (!pick) console.log('menu missed the campfire: ' + ids.join(' '));
  const spots = [
    { x: camp.x - 2.5, y: camp.y + 1 },
    { x: camp.x + 0.5, y: camp.y + 3 },
    { x: camp.x - 0.5, y: camp.y - 3 },
  ];
  const placed = () => page.evaluate(() => goldfantasy.app.gameSession.game.town.placed.filter((b) => b.kind === 42).length);
  for (const [i, spot] of spots.entries()) {
    if (i) {
      await page.keyboard.press('b');
      await frames(6);
    }
    const again = (await housing()).find((id) => /pick-Campfire$/.test(id));
    if (again) await click(again);
    // A card arriving over the menu can close it: the tool is then taken as the menu's tile would take it.
    else
      await page.evaluate(async () => {
        const { Tool } = await import('/packages/engine/src/game-tools.ts');
        goldfantasy.app.gameSession.game.selectTool(Tool.Campfire);
      });
    await frames(3);
    const at = await screenOf(spot);
    await page.mouse.move(at.x, at.y);
    await frames(3);
    if (!i) await shot('02-ghost', 'A campfire in hand within Odin\'s reach');
    const before = await placed();
    await page.mouse.click(at.x, at.y);
    await frames(3);
    if ((await placed()) === before) console.log('not staked at', spot, await page.evaluate(() => goldfantasy.app.gameSession.game.status));
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await frames(2);
  }
  const staked = await placed();
  assert.ok(staked >= 2, `Campfires staked: ${staked}`);
  await page.mouse.move(1190, 10);
  await frames(2);
  await shot('03-staked', `${staked} campfires staked round the camp`);
  const built = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game,
      t = g.town,
      { startPlay } = await import('/studies/play/player.ts'),
      player = startPlay(t, g),
      fires = () => t.placed.filter((b) => b.kind === 42);
    let seconds = 0;
    for (; seconds < 1200 && !fires().every((b) => b.built()); seconds += 0.1) {
      t.advance(0.1);
      g.dispatchWork();
      player.step(0.1);
    }
    return {
      seconds: Math.round(seconds),
      built: fires().filter((b) => b.built()).length,
      waiting: fires().filter((b) => !b.built()).map((b) => JSON.stringify(b.materials.delivered)),
    };
  });
  console.log('built', JSON.stringify(built));
  await dismiss();
  for (const [hour, when] of [[11, 'day'], [22.5, 'night']])
    for (const [zoom, how] of [[1, 'usual'], [3, 'near']]) {
      await dismiss();
      await page.mouse.move(1190, 10);
      await stand(zoom, hour);
      await frames(6);
      await shot(`${when}-${how}`, `${when}, zoom ${zoom}: the camp without a fire, campfires round it, tree children at work`);
    }
  // Close by one fire, tree children set before it, behind it and beside it.
  for (const [hour, when] of [[11, 'day'], [22.5, 'night']]) {
    await dismiss();
    await page.mouse.move(1190, 10);
    const fire = await page.evaluate(async ({ hour }) => {
      const g = goldfantasy.app.gameSession.game,
        t = g.town;
      const { isSprout } = await import('/packages/engine/src/sprouts.ts');
      const { project } = await import('/packages/engine/src/geometry.ts');
      const { forgetTicks } = await import('/apps/web/src/native/presented-motion.ts');
      const fire = t.placed.filter((b) => b.kind === 42 && b.built())[0];
      t.editHour(hour);
      t.changes++;
      const kids = t.folk.filter((p) => isSprout(p) && p.health > 0);
      const ring = [[0.62, 0.62], [0.35, 0.75], [0.75, 0.35], [-0.6, -0.6], [-0.7, 0.2], [0.2, -0.7], [1.1, 1.1]];
      kids.slice(0, ring.length).forEach((p, i) => {
        p.position = { x: fire.center.x + ring[i][0], y: fire.center.y + ring[i][1] };
        p.path = [];
      });
      const odin = t.folk[0];
      odin.position = t.grid.nearestWalkable({ x: fire.center.x + 1.6, y: fire.center.y + 0.4 });
      odin.path = [];
      forgetTicks(t);
      const aim = project(odin.position.x, odin.position.y);
      g.camera.x = aim.x;
      g.camera.y = aim.y - 32;
      g.camera.zoom = 6;
      return { ...fire.center };
    }, { hour });
    await frames(1);
    await shot(`${when}-close-ring`, `${when}, zoom 6: one campfire, tree children before it, behind it and beside it`);
    if (when === 'day') {
      for (let i = 0; i < 3; i++) {
        const at = await screenOf(fire);
        await page.mouse.move(at.x, at.y - 30);
        await frames(3);
      }
      await shot('day-close-hover', 'The pointer on the fire: "Campfire"');
    }
  }
  if (errors.length) console.log('errors', errors);
  const cells = [];
  for (const s of shots) {
    const data = (await readFile(resolve(out, s.file))).toString('base64');
    cells.push(`<figure><img src="data:image/png;base64,${data}"><figcaption>${s.file}: ${s.label}</figcaption></figure>`);
  }
  const sheet = await browser.newPage({ viewport: { width: 1640, height: 800 } });
  await sheet.setContent(`<style>body{margin:10px;background:#222;color:#eee;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:10px}
figure{margin:0}img{width:800px;display:block}figcaption{padding:4px 0;max-width:800px}</style>${cells.join('')}`);
  await sheet.screenshot({ path: resolve(out, 'sheet.jpg'), type: 'jpeg', quality: 84, fullPage: true });
} finally {
  await browser?.close();
  await server.close();
}
