// The dawn's placement and the selection in the real app (`unit-select.ts`, `placement-mode.ts`): the scripted player of `studies/play` with the placing player of
// `measure.ts` ("place"), a capture at each dawn, mid-day, each day held and each night, then a real drag of a tree
// child by mouse or by finger and a check that it was placed.
//   node studies/rounds/play.browser.mjs <desk|phone> <seed> [minutes] [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  device = args[0] ?? 'desk',
  seed = Number(args[1] ?? 5),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-rounds2/select');
await mkdir(out, { recursive: true });
const touch = device === 'phone',
  viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  tag = `${device}-s${seed}`;
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 }),
    page = await context.newPage(),
    errors = [];
  await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ rounds: true, merge: false, randomBirth: false, mashing: false })));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n, step = 1 / 30) =>
    page.evaluate(({ n, step }) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const seconds = (window.shotClock += step);
        if (i >= n - 2) host.render(seconds);
        else app.render(host.width, host.height, seconds);
      }
    }, { n, step });
  const bounds = (id, menu = false) =>
    page.evaluate(({ id, menu }) => {
      const app = goldfantasy.app;
      return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
    }, { id, menu });
  const click = async (id, menu = false) => {
    const r = await bounds(id, menu);
    if (!r) return false;
    if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
    else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await frames(2);
    return true;
  };
  await frames(4);
  for (let i = 0; i < 60 && !(await click('new-game', true)); i++) await frames(10);
  for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) {
    await page.keyboard.press('Escape');
    await frames(10);
  }
  await frames(30);
  if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
  // A crowd of every kind about the field's neck at the first dawn, made at once so the pictures need no long play.
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    const sprouts = await import('/packages/engine/src/sprouts.ts'), geo = await import('/packages/engine/src/geometry.ts');
    const rounds = await import('/packages/engine/src/raid-rounds.ts'), odin = (await import('/packages/engine/src/odin-player.ts')).odinOf(t);
    window.R = { rounds, odin, sprouts, roles: await import('/packages/engine/src/night-roles.ts'), sel: await import('/apps/web/src/native/unit-select.ts'), geo };
    const kinds = ['warrior', 'warrior', 'archer', 'archer', 'mage', 'breaker', 'worker', 'worker', 'worker', 'warrior', 'archer', 'worker'];
    kinds.forEach((kind, i) => sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable(geo.point(odin.position.x + 1.5 + (i % 4) * 0.7, odin.position.y + 1 + Math.floor(i / 4) * 0.7)), kind));
    for (let i = 0; i < 20; ++i) { t.advance(0.1); g.dispatchWork(); }
  });
  await frames(20);
  const screenOf = (fn) => page.evaluate(fn);
  const shot = async (name) => { await frames(8); await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) }); };
  const crowd = await screenOf(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, R = window.R;
    const pts = t.folk.filter((p) => R.sprouts.isSprout(p) && p.health > 0).map((p) => g.camera.toScreen(R.geo.project(p.position.x, p.position.y), g.viewWidth, g.viewHeight));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { left: Math.min(...xs) - 20, right: Math.max(...xs) + 20, top: Math.min(...ys) - 30, bottom: Math.max(...ys) + 12, phase: R.rounds.roundOutlook(t)?.phase ?? 'dawn' };
  });
  console.log(tag, 'crowd', JSON.stringify(crowd));
  const result = {};
  if (!touch) {
    await page.mouse.move(crowd.left, crowd.top);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(crowd.left + (crowd.right - crowd.left) * i / 8, crowd.top + (crowd.bottom - crowd.top) * i / 8); await frames(1); }
    await shot('a-box');
    await page.mouse.up();
    await shot('b-selected');
    result.selected = await page.evaluate(() => window.R.sel.selected(goldfantasy.app.gameSession.game.town).length);
    const target = { x: crowd.right + 160, y: crowd.top - 40 };
    await page.mouse.click(target.x, target.y, { button: 'right' });
    await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; for (let i = 0; i < 40; ++i) { g.town.advance(0.1); g.dispatchWork(); } });
    await shot('c-placed');
    await page.keyboard.down('Shift');
    await page.mouse.click(target.x + 120, target.y - 70, { button: 'right' });
    await page.keyboard.up('Shift');
    await shot('d-path');
    result.slots = await page.evaluate(() => window.R.roles.slotsOf(goldfantasy.app.gameSession.game.town).map((s) => `${s.kind}:${s.path.length}`).join(' '));
    // Movement keys pan the free view at dawn and do not walk Odin.
    const before = await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; return { cam: g.camera.x, odin: window.R.odin.position.x }; });
    await page.keyboard.down('KeyD');
    for (let i = 0; i < 20; ++i) { await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; g.town.advance(1 / 30); }); await frames(1); }
    await page.keyboard.up('KeyD');
    const after = await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; return { cam: g.camera.x, odin: window.R.odin.position.x }; });
    result.keysPan = after.cam > before.cam + 5; result.keysWalk = Math.abs(after.odin - before.odin) > 0.05;
    await shot('e-panned');
  } else {
    // Placement on a phone: a one-finger drag over open ground draws the box.
    const cdp = await context.newCDPSession(page);
    const touchAt = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 1 }] });
    await touchAt('touchStart', { x: crowd.left, y: crowd.top });
    await frames(2);
    for (let i = 1; i <= 8; i++) { await touchAt('touchMove', { x: crowd.left + (crowd.right - crowd.left) * i / 8, y: crowd.top + (crowd.bottom - crowd.top) * i / 8 }); await frames(1); }
    await shot('a-box');
    await touchAt('touchEnd', { x: crowd.right, y: crowd.bottom });
    await shot('b-selected');
    result.selected = await page.evaluate(() => window.R.sel.selected(goldfantasy.app.gameSession.game.town).length);
    // A tap on ground places the selection.
    const target = { x: Math.min(360, crowd.right + 60), y: Math.max(200, crowd.top - 80) };
    await page.touchscreen.tap(target.x, target.y);
    await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; for (let i = 0; i < 40; ++i) { g.town.advance(0.1); g.dispatchWork(); } });
    await shot('c-placed');
    result.slots = await page.evaluate(() => window.R.roles.slotsOf(goldfantasy.app.gameSession.game.town).length);
  }
  // Begin the day by its button; then on touch a finger on open ground is the joystick again and walks Odin.
  await click('round-begin');
  await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; for (let i = 0; i < 30; ++i) { g.town.advance(0.1); g.dispatchWork(); } });
  result.phase = await page.evaluate(() => window.R.rounds.roundOutlook(goldfantasy.app.gameSession.game.town)?.phase);
  await shot('f-day');
  if (touch) {
    const cdp = await context.newCDPSession(page);
    const touchAt = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 2 }] });
    const start = { x: 80, y: 560 }, from = await page.evaluate(() => ({ ...window.R.odin.position }));
    await touchAt('touchStart', start);
    for (let i = 1; i <= 4; i++) { await touchAt('touchMove', { x: start.x + 15 * i, y: start.y }); await frames(1); }
    await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; for (let i = 0; i < 20; ++i) g.town.advance(0.05); });
    await touchAt('touchEnd', start);
    const to = await page.evaluate(() => ({ ...window.R.odin.position }));
    result.joystickWalks = Math.hypot(to.x - from.x, to.y - from.y) > 0.2;
  }
  console.log(tag, JSON.stringify(result), 'errors:', JSON.stringify(errors.slice(0, 5)));
  await writeFile(resolve(out, `${tag}.json`), JSON.stringify({ result, errors }, null, 1));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
