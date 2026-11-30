// Give life and mashing by real input in the real app: Odin set by a tree gives it life by the earlier hold (E on a
// desk; by himself on the phone), the tree paling in steps, a picture each quarter of the hold; a held E is one press;
// left be he takes up no felling of his own; a long press on Odin still shows his buttons on the phone.
//   node studies/merge/press.browser.mjs <desk|phone> [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  device = args[0] ?? 'desk',
  phone = device === 'phone',
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-merge/v2/press'),
  viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const results = [];
const check = (name, ok, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: phone, deviceScaleFactor: 1 }),
    page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
  const tap = async (x, y) => (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await tap(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
  await frames(30);
  await page.evaluate(async () => {
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    window.m = {
      act: await import('/packages/engine/src/odin-act.ts'),
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      mash: await import('/packages/engine/src/odin-mash.ts'),
      map: await import('/packages/engine/src/world-map.ts'),
      arc: await import('/apps/web/src/native/odin-arc.ts'),
      bc: await import('/packages/engine/src/building-catalog.ts'),
    };
  });
  if (!phone) await page.mouse.move(viewport.width - 8, viewport.height - 8);
  // Odin beside the nearest tree he can give life, the raiders kept away.
  const setup = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0], w = t.world.width();
    t.beasts.length = 0;
    let best = -1, gap = 1e9, foot = null;
    for (let y = 0; y < t.world.height(); ++y) for (let x = 0; x < w; ++x) {
      const n = t.world.at(x, y).trees;
      if (!n || !m.sprouts.canGiveLife(t, y * w + x)) continue;
      const f = m.map.treePosition(t.world, x, y, n - 1), d = Math.hypot(f.x - o.position.x, f.y - o.position.y);
      if (d < gap && t.grid.walkable(t.grid.nearestWalkable({ x: f.x + 0.9, y: f.y + 0.4 }))) [best, gap, foot] = [y * w + x, d, f];
    }
    o.position = t.grid.nearestWalkable({ x: foot.x + 0.8, y: foot.y + 0.5 });
    o.path = [];
    return { cell: best, foot };
  });
  await frames(30);
  const odinScreen = () => page.evaluate(() => { const g = goldfantasy.app.gameSession.game; return m.arc.odinFeet(g); });
  const kids = () => page.evaluate(() => m.sprouts.sproutCount(goldfantasy.app.gameSession.game.town));
  const press = async () => {
    if (phone) {
      const at = await odinScreen();
      await page.touchscreen.tap(at.x, at.y - 20);
    } else await page.keyboard.press('KeyE');
    await page.evaluate(() => goldfantasy.app.gameSession.game.town.advance(0.15));
    await frames(4);
  };
  const before = await kids();
  await page.screenshot({ path: resolve(out, `${device}-give-0.png`) });
  // Desk: one press of E. Phone: he takes it up himself once played (a tap near him plays him).
  if (phone) {
    const at = await odinScreen();
    await page.touchscreen.tap(at.x + 60, at.y + 60);
  } else await page.keyboard.press('KeyE');
  for (let i = 1; i <= 5; ++i) {
    await page.evaluate(() => goldfantasy.app.gameSession.game.town.advance(0.25));
    await frames(3);
    results.push(`after ${i * 0.25} s: giving ${await page.evaluate(() => JSON.stringify(goldfantasy.app.gameSession.game.town.giving))}`);
    await page.screenshot({ path: resolve(out, `${device}-give-${i}.png`) });
  }
  await page.evaluate(() => goldfantasy.app.gameSession.game.town.advance(0.3));
  await frames(14);
  await page.screenshot({ path: resolve(out, `${device}-give-made.png`) });
  const after = await kids();
  check('the hold gives a tree life', after > before, `${before} -> ${after}`);
  // A held E's repeats are not presses: holding it for a second lands one stroke on the next tree at most.
  if (!phone) {
    const pressed = await page.evaluate(() => m.mash.mashPresses(goldfantasy.app.gameSession.game.town));
    await page.keyboard.down('KeyE');
    for (let i = 0; i < 20; ++i) {
      await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', repeat: true, bubbles: true })));
      await page.evaluate(() => goldfantasy.app.gameSession.game.town.advance(0.05));
      await frames(1);
    }
    await page.keyboard.up('KeyE');
    const later = await page.evaluate(() => m.mash.mashPresses(goldfantasy.app.gameSession.game.town));
    check('a held key is one press', later - pressed <= 1, `${later - pressed} counted`);
  }
  // Unpressed, Odin gives no life and fells nothing by himself.
  const idle = await page.evaluate(() => {
    const t = goldfantasy.app.gameSession.game.town, n = m.sprouts.sproutCount(t), trees = t.world.at(t.folk[0].position.x | 0, t.folk[0].position.y | 0).trees;
    for (let i = 0; i < 100; ++i) t.advance(0.1);
    return { made: m.sprouts.sproutCount(t) - n, giving: !!t.giving, own: t.behaviour.own?.kind ?? null };
  });
  check('unpressed he takes up no felling of his own', idle.own !== 'fell' && idle.own !== 'mine', JSON.stringify(idle));
  // A long press on Odin still shows his buttons on the phone, and a tap there is not a long press.
  if (phone) {
    const at = await odinScreen();
    const shownBefore = await page.evaluate(() => goldfantasy.app.gameSession.game.arcOpen);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y - 20 }] });
    for (let i = 0; i < 45; ++i) {
      await page.waitForTimeout(16);
      await frames(1);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await frames(2);
    const shownAfter = await page.evaluate(() => goldfantasy.app.gameSession.game.arcOpen);
    check('a long press on Odin still shows his buttons', shownAfter !== shownBefore, `${shownBefore} -> ${shownAfter}`);
    await page.screenshot({ path: resolve(out, `${device}-arc.png`) });
  }
  console.log(results.join('\n'));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
