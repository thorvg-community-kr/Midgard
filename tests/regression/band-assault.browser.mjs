// The stand at the way in, now a painted formation (the user, 2026-12-01: "Also remove the feature of the children
// following Odin." and "Let's just make it possible to draw a formation."): with the rounds on, Formation opened by real
// input (F on a desk, the drawer's button on a phone), a kind chosen and strokes painted with the mouse or a finger;
// every unit goes to its place; a newcomer joins without the others moving far; the day begun by its button; through
// the battle every placed unit holds within its guard of its place and the horde is fought there. It was the band's
// call, post and focus against the horde, which went with the band.
// Run from the repository root: node tests/regression/band-assault.browser.mjs [desk|phone]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  devices = args.filter((a) => a === 'desk' || a === 'phone'),
  out = resolve('artifacts/regression/band-assault');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const log = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of devices.length ? devices : ['desk', 'phone']) {
    const touch = device === 'phone',
      viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 }),
      page = await context.newPage();
    await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ rounds: true, randomBirth: false })));
    page.on('pageerror', (e) => log.push(`${device} page error ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
    const play = (seconds) => page.evaluate((n) => { for (let i = 0; i < n; i++) { goldfantasy.app.gameSession.game.town.advance(1 / 60); goldfantasy.app.gameSession.game.dispatchWork?.(); goldfantasy.host.render((window.clock += 1 / 60)); } }, Math.round(seconds * 60));
    const shot = async (name) => { await frames(3); await page.screenshot({ path: resolve(out, `${device}-${name}.png`) }); };
    const bounds = (id) => page.evaluate((id) => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === id)?.bounds ?? null, id);
    const tap = async (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    const press = async (id) => {
      const r = await bounds(id);
      if (!r) return false;
      await tap(r.x + r.w / 2, r.y + r.h / 2);
      await frames(3);
      return true;
    };
    await frames(4);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    await tap(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await frames(30);
    if (!touch) await page.mouse.move(viewport.width - 8, viewport.height - 8);
    // Tree children made at once: six warriors and eight archers by Odin, a first tent standing.
    await page.evaluate(async () => {
      (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
      const t = goldfantasy.app.gameSession.game.town, o = t.folk[0], s = await import('/packages/engine/src/sprouts.ts');
      window.F = { paint: await import('/packages/engine/src/formation-paint.ts'), roles: await import('/packages/engine/src/night-roles.ts'), rounds: await import('/packages/engine/src/raid-rounds.ts'), s, geo: await import('/packages/engine/src/geometry.ts') };
      const kinds = ['warrior', 'warrior', 'warrior', 'warrior', 'warrior', 'warrior', 'archer', 'archer', 'archer', 'archer', 'archer', 'archer', 'archer', 'archer'];
      kinds.forEach((kind, i) => s.makeSprout(t, s.TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: o.position.x - 1 + (i % 5) * 0.5, y: o.position.y + 1.5 + Math.floor(i / 5) * 0.5 }), kind));
    });
    await play(1);
    await shot('01-first-night');
    assert.ok(await page.evaluate(() => goldfantasy.app.gameSession.game.arcOpen), 'Odin\'s buttons show by themselves in the first night');
    // Formation: F on a desk, the drawer's button on a phone.
    if (touch) await press('odin/formation');
    else { await page.keyboard.press('KeyF'); await frames(3); }
    await shot('02-formation-open');
    // The screen of a world point.
    const screenOf = (dx, dy) => page.evaluate(({ dx, dy }) => {
      const g = goldfantasy.app.gameSession.game, o = g.town.folk[0], p = F.geo.project(o.position.x + dx, o.position.y + dy);
      return g.camera.toScreen(p, g.viewWidth, g.viewHeight);
    }, { dx, dy });
    const stroke = async (points) => {
      const s = [];
      for (const [dx, dy] of points) s.push(await screenOf(dx, dy));
      if (touch) {
        const cdp = await context.newCDPSession(page);
        const at = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 1 }] });
        await at('touchStart', s[0]);
        await frames(1);
        for (let i = 1; i < s.length; ++i) for (let k = 1; k <= 4; ++k) { await at('touchMove', { x: s[i - 1].x + (s[i].x - s[i - 1].x) * k / 4, y: s[i - 1].y + (s[i].y - s[i - 1].y) * k / 4 }); await frames(1); }
        await at('touchEnd', s.at(-1));
      } else {
        await page.mouse.move(s[0].x, s[0].y);
        await page.mouse.down();
        for (let i = 1; i < s.length; ++i) await page.mouse.move(s[i].x, s[i].y, { steps: 6 });
        await page.mouse.up();
        await page.mouse.move(viewport.width - 8, viewport.height - 8);
      }
      await frames(3);
    };
    const placed = () => page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; return F.roles.slotsOf(t).map((s) => ({ kind: s.kind, unit: s.unit, at: { x: +s.at.x.toFixed(2), y: +s.at.y.toFixed(2) } })); });
    // Warriors (the first tile): a long row, sparse for six.
    await stroke([[-5, -3], [5, -3]]);
    await shot('03-warriors-painted');
    // Archers: choose their tile, a short stroke, overfull for eight.
    await press('formation/kind-archer');
    // A short stroke on free ground of the play area near Odin, clear of what the warriors hold and of his buttons.
    const free = await page.evaluate(() => {
      const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0], w = t.world.width(),
        taken = new Set(F.paint.formationStrokes(t).flatMap((st) => st.points.map((q) => Math.floor(q.y) * w + Math.floor(q.x))));
      for (let k = 0; k < 400; ++k) {
        const dx = (k % 20) - 10, dy = Math.floor(k / 20) - 10;
        const x = Math.floor(o.position.x + dx), y = Math.floor(o.position.y + dy), cells = [0, 1, 2].map((i) => y * w + x + i);
        const at = F.geo.project(x + 1.5, y + 0.5), s = g.camera.toScreen(at, g.viewWidth, g.viewHeight);
        if (cells.every((c) => F.paint.paintable(t, c) && !taken.has(c)) && !g.context.controlAt(s.x, s.y) && s.x > 40 && s.x < g.viewWidth - 40 && s.y > 180 && s.y < g.viewHeight * 0.5)
          return [[x + 0.5 - o.position.x, y + 0.5 - o.position.y], [x + 2.5 - o.position.x, y + 0.5 - o.position.y]];
      }
      return null;
    });
    assert.ok(free, 'Free ground near Odin for the archers');
    await stroke(free);
    await shot('04-archers-painted');
    const first = await placed();
    const painted = await page.evaluate(() => Object.fromEntries([...F.paint.paintedKinds(goldfantasy.app.gameSession.game.town)].map(([k, c]) => [k, c.length])));
    assert.ok(painted.warrior > 0 && painted.archer > 0, 'Both kinds painted by real strokes: ' + JSON.stringify(painted));
    assert.equal(first.length, 14, 'Every warrior and archer has a place');
    await play(3);
    await shot('05-running-at-night');
    // Clear the archers' and paint them again elsewhere.
    await press('formation/clear');
    await shot('06-archers-cleared');
    await stroke([[-3, -2], [-3, 2]]);
    await play(1);
    await shot('07-archers-repainted');
    // A unit born at dawn joins: the others' places are kept.
    const before = await placed();
    await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town, o = t.folk[0]; F.s.makeSprout(t, F.s.TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: o.position.x + 1, y: o.position.y + 1 }), 'warrior'); });
    await play(1.5);
    const after = await placed();
    const moved = before.filter((b) => b.kind === 'warrior').map((b) => { const a = after.find((q) => q.unit === b.unit); return a ? +Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y).toFixed(2) : null; });
    assert.ok(moved.every((d) => d !== null && d <= 1.01), 'The others move a tile at most for a newcomer: ' + JSON.stringify(moved));
    assert.ok(after.some((q) => q.kind === 'warrior' && !before.some((b) => b.unit === q.unit)), 'The newcomer has a place');
    await shot('08-newcomer');
    await press('formation/done');
    // The horn: the dawn called, the day begins and they hold their places.
    // The dawn comes by itself; the check calls it at once rather than wait out the night.
    assert.ok(await page.evaluate(async () => (await import('/packages/engine/src/raid-rounds.ts')).callRound(goldfantasy.app.gameSession.game.town)), 'The dawn is called');
    await play(0.5);
    await shot('09-day-begins');
    await play(4);
    await shot('10-holding');
    const far = await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; return F.roles.slotsOf(t).map((s) => { const p = t.person(s.unit); return p ? +Math.hypot(p.position.x - s.at.x, p.position.y - s.at.y).toFixed(2) : -1; }); });
    assert.ok(far.every((d) => d >= 0 && d <= 0.7), 'Each stands on its place: ' + JSON.stringify(far));
    // The battle: thirty seconds of the horde; every placed unit stays within its guard of its place.
    const felled = await page.evaluate(() => goldfantasy.app.gameSession.game.town.chronicle.monstersSlain);
    await play(30);
    await shot('11-battle');
    const guard = await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; return F.roles.slotsOf(t).filter((s) => t.person(s.unit)?.health > 0).map((s) => { const p = t.person(s.unit); return +Math.hypot(p.position.x - s.at.x, p.position.y - s.at.y).toFixed(2); }); });
    assert.ok(guard.every((d) => d <= 5.5), 'Every placed unit keeps within its guard: ' + JSON.stringify(guard));
    assert.ok(await page.evaluate((n) => goldfantasy.app.gameSession.game.town.chronicle.monstersSlain > n, felled), 'The horde is fought');
    assert.deepEqual(log.filter((l) => l.includes('page error')), []);
    console.log(`${device} formation stand passed`);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}

