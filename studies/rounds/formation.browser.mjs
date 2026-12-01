// The formation painted like a road, in the real app (the user, 2026-12-01: "Let's just make it possible to draw a
// formation."): the first night with Odin's buttons shown and "Begin the day" pointed at; Formation opened from his
// buttons (F on a desk, the drawer's button on a phone); a kind chosen and a stroke painted with the mouse or a finger;
// the translucent coloured sheet; Clear and paint again; a sparse fill and an overfull one; the horn and the units
// running to their places; a unit born at dawn joining while the others stay put.
//   node studies/rounds/formation.browser.mjs [desk|phone ...] [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  devices = args.filter((a) => a === 'desk' || a === 'phone'),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-rounds2/formation');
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
    log.push(`${device}: buttons shown in the first night: ${await page.evaluate(() => goldfantasy.app.gameSession.game.arcOpen)}; Begin control ${JSON.stringify(await bounds('round-begin'))}`);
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
    await stroke([[-1, -1.6], [0.6, -1.6]]);
    await shot('04-archers-painted');
    const first = await placed();
    log.push(`${device}: painted ${JSON.stringify(await page.evaluate(() => [...F.paint.paintedKinds(goldfantasy.app.gameSession.game.town)].map(([k, c]) => [k, c.length])))}; places ${first.length}`);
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
    log.push(`${device}: a seventh warrior born: the six moved ${JSON.stringify(moved)}; it has a place: ${after.some((q) => q.kind === 'warrior' && !before.some((b) => b.unit === q.unit))}`);
    await shot('08-newcomer');
    await press('formation/done');
    // The horn: the day begins and they hold their places.
    await press('round-begin');
    await play(0.5);
    await shot('09-day-begins');
    await play(4);
    await shot('10-holding');
    const far = await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; return F.roles.slotsOf(t).map((s) => { const p = t.person(s.unit); return p ? +Math.hypot(p.position.x - s.at.x, p.position.y - s.at.y).toFixed(2) : -1; }); });
    log.push(`${device}: four seconds into the day, each unit's distance from its place ${JSON.stringify(far)}`);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'log.txt'), log.join('\n') + '\n');
console.log(log.join('\n'));
