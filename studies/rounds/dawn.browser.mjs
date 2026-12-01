// The dawn's preparation in the real app: today's two kinds, Give life held tree after tree, and a line drawn by a drag: the scripted player of `studies/play` with the placing player of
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
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-rounds2/dawn');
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
  await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ rounds: true, merge: false, randomBirth: true, mashing: false })));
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
  const shot = async (name) => { await frames(6); await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) }); };
  const sim = (seconds) => page.evaluate(async (seconds) => {
    const g = goldfantasy.app.gameSession.game;
    for (let i = 0; i < seconds * 10; ++i) { g.town.advance(0.1); g.dispatchWork(); if (i % 3 === 0) goldfantasy.app.render(goldfantasy.host.width, goldfantasy.host.height, (window.shotClock += 0.1)); }
  }, seconds);
  // The first dawn, with every kind opened and a crowd of each.
  const info = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    const sprouts = await import('/packages/engine/src/sprouts.ts'), geo = await import('/packages/engine/src/geometry.ts');
    window.D = { sprouts, geo, sel: await import('/apps/web/src/native/unit-select.ts'), rounds: await import('/packages/engine/src/raid-rounds.ts'), odin: (await import('/packages/engine/src/odin-player.ts')).odinOf(t) };
    for (const id of ['type:warrior', 'type:archer', 'type:mage', 'type:breaker']) t.told.push('perk:' + id);
    const odin = window.D.odin, kinds = ['warrior', 'archer', 'warrior', 'mage', 'breaker', 'archer', 'worker', 'worker', 'worker', 'worker'];
    kinds.forEach((kind, i) => sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable(geo.point(odin.position.x - 1 + (i % 5) * 0.6, odin.position.y + 2 + Math.floor(i / 5) * 0.6)), kind));
    for (let i = 0; i < 80; ++i) { t.advance(0.1); g.dispatchWork(); }
    return { phase: window.D.rounds.roundOutlook(t)?.phase, pair: sprouts.birthPair(t), kids: t.folk.filter(sprouts.isSprout).length };
  });
  console.log(tag, 'dawn', JSON.stringify(info));
  if (!touch) {
    await page.keyboard.press('KeyQ');
    await shot('a-two-candidates');
    await page.keyboard.press('Digit2');
    await page.keyboard.press('KeyQ');
  } else {
    await shot('a-two-candidates');
  }
  // The nearest tree Odin can give life, on the screen.
  const tree = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, D = window.D, map = t.world, w = map.width(), o = D.odin.position;
    let best = null, gap = 1e9;
    for (let y = Math.floor(o.y - 8); y < o.y + 8; ++y) for (let x = Math.floor(o.x - 8); x < o.x + 8; ++x) {
      if (!map.at(x, y).trees || !D.sprouts.canGiveLife(t, y * w + x)) continue;
      const d = Math.hypot(x - o.x, y - o.y);
      if (d < gap) [best, gap] = [{ x, y, cell: y * w + x }, d];
    }
    if (!best) return null;
    const s = g.camera.toScreen(D.geo.project(best.x + 0.5, best.y + 0.5), g.viewWidth, g.viewHeight);
    return { x: s.x, y: s.y - 30, kids: t.folk.filter(D.sprouts.isSprout).length };
  });
  const result = { tree };
  if (tree) {
    const cdp = touch ? await context.newCDPSession(page) : null;
    if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tree.x, y: tree.y, id: 1 }] });
    else { await page.mouse.move(tree.x, tree.y); await page.mouse.down(); }
    await sim(1.0);
    await shot('b-hold-paling');
    await sim(4);
    result.afterHold = await page.evaluate(() => goldfantasy.app.gameSession.game.town.folk.filter(window.D.sprouts.isSprout).length);
    await shot('c-held-on');
    if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    // An early release gives nothing.
    const before = result.afterHold;
    const next = await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; return { x: g.viewWidth / 2, y: g.viewHeight / 2 }; });
    void next;
    result.before = before;
  }
  // Every tree child selected, then a line drawn by a drag on the ground to the right of the crowd.
  const ends = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, D = window.D;
    for (const p of t.folk) if (D.sprouts.isSprout(p) && p.health > 0) D.sel.selectOne(t, p.id, true);
    return { a: { x: g.viewWidth * 0.3, y: g.viewHeight * 0.45 }, b: { x: g.viewWidth * 0.75, y: g.viewHeight * 0.38 } };
  });
  if (!touch) {
    await page.mouse.move(ends.a.x, ends.a.y);
    await page.mouse.down({ button: 'right' });
    for (let i = 1; i <= 6; i++) { await page.mouse.move(ends.a.x + (ends.b.x - ends.a.x) * i / 6, ends.a.y + (ends.b.y - ends.a.y) * i / 6); await frames(1); }
    await shot('d-line-preview');
    await page.mouse.up({ button: 'right' });
  } else {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ends.a.x, y: ends.a.y, id: 3 }] });
    await frames(2);
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ends.a.x + (ends.b.x - ends.a.x) * i / 6, y: ends.a.y + (ends.b.y - ends.a.y) * i / 6, id: 3 }] }); await frames(1); }
    await shot('d-line-preview');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await sim(6);
  result.slots = await page.evaluate(async () => (await import('/packages/engine/src/night-roles.ts')).slotsOf(goldfantasy.app.gameSession.game.town).length);
  await shot('e-line-placed');
  console.log(tag, JSON.stringify(result), 'errors', JSON.stringify(errors.slice(0, 5)));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
