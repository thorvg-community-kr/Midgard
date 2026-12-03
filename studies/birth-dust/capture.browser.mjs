// A tree given life in the real app, frame by frame at a close zoom: the newborns of each kind (worker, warrior, archer,
// mage) and their rune written on the ground (birth-runes.ts), desktop and phone.
//   node studies/birth-rune/capture.browser.mjs [--out dir] [--tag name]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  outAt = args.indexOf('--out'),
  tagAt = args.indexOf('--tag'),
  tag = tagAt >= 0 ? args[tagAt + 1] : 'after',
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/birth-rune');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const log = [];
// Seconds after the tree gives way at which a frame is kept.
const marks = [0.1, 0.25, 0.4, 0.55, 0.75, 1.0, 1.3, 1.6, 1.9];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of ['desk', 'phone']) {
    const phone = device === 'phone',
      context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 }),
      page = await context.newPage();
    page.on('pageerror', (e) => log.push(`page error ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
    await frames(4);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    phone ? await page.touchscreen.tap(start.x + start.w / 2, start.y + start.h / 2) : await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await frames(30);
    await page.evaluate(async () => {
      (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
      window.m = {
        sprouts: await import('/packages/engine/src/sprouts.ts'), map: await import('/packages/engine/src/world-map.ts'),
        geo: await import('/packages/engine/src/geometry.ts'), gear: await import('/packages/engine/src/sprout-gear.ts'),
        person: await import('/packages/engine/src/person.ts'),
      };
      const t = goldfantasy.app.gameSession.game.town;
      // No first-life moment, no hints: the plain making.
      t.told.push('hint:first-life', 'hint:give-life', 'hint:tent', 'hint:switch-kind', 'hint:formation');
    });
    // Take the opening choice, and any other, so no card stands over the world.
    // The opening choice waits for the arrival's camera to rest, so wait for it to come and be taken.
    for (let i = 0, taken = false; i < 120; ++i) {
      const open = await page.evaluate(async () => (await import('/apps/web/src/native/odin-perk-hud.ts')).perkCardsOpen(goldfantasy.app.gameSession.game));
      if (!open && taken && i > 10) break;
      if (open) {
        taken = true;
        await page.evaluate(async () => (await import('/apps/web/src/native/odin-perk-hud.ts')).perkCardsKey(goldfantasy.app.gameSession.game, '1'));
      }
      await frames(20);
    }
    if (!phone) await page.mouse.move(8, 8);
    const used = [];
    for (const kind of ['worker', 'warrior', 'archer', 'mage']) {
      const found = await page.evaluate(({ used }) => {
        const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk.find((p) => p.name === 'Odin') ?? t.folk[0], w = t.world.width();
        t.beasts.length = 0;
        t.giving = null;
        let best = null, gap = 1e9;
        for (let y = 0; y < t.world.height(); ++y) for (let x = 0; x < w; ++x) {
          const n = t.world.at(x, y).trees;
          if (!n || used.includes(y * w + x) || !m.sprouts.canGiveLife(t, y * w + x)) continue;
          const f = m.map.treePosition(t.world, x, y, n - 1), d = Math.hypot(f.x - o.position.x, f.y - o.position.y);
          const stand = t.grid.nearestWalkable({ x: f.x + 0.9, y: f.y + 0.6 });
          if (d < gap && Math.hypot(stand.x - f.x, stand.y - f.y) < 1.4) [best, gap] = [{ cell: y * w + x, foot: f, stand }, d];
        }
        if (!best) return null;
        o.position = best.stand;
        o.path = [];
        o.purse = 0;
        g.zoomGoal = 7;
        return best;
      }, { used });
      if (!found) { log.push(`${device} ${kind}: no tree`); continue; }
      used.push(found.cell);
      await frames(50);
      const shots = [];
      const ok = await page.evaluate(({ cell }) => {
        const t = goldfantasy.app.gameSession.game.town;
        t.giving = null;
        return m.sprouts.beginGiveLife(t, cell);
      }, found);
      if (!ok) { log.push(`${device} ${kind}: could not give life`); continue; }
      // Mash until the tree gives way; the newborns are made the kind wanted before the picture first sees them.
      let wake = null;
      for (let k = 0; k < 400 && !wake; ++k) {
        wake = await page.evaluate(({ cell, kind }) => {
          const g = goldfantasy.app.gameSession.game, t = g.town;
          if (t.giving) m.sprouts.pressGiveLife(t, cell);
          const before = t.nextTreeEvent;
          t.advance(1 / 60);
          goldfantasy.host.render((window.clock += 1 / 60));
          const ev = t.timberEvents.find((e) => e.serial >= before && e.kind === m.person.TreeWorkKind.Wake);
          if (ev) {
            const calling = { worker: 0, warrior: 0, archer: 0, mage: 0 };
            for (const id of ev.born ?? []) {
              const p = t.person(id), C = m.person.Calling;
              p.calling = { worker: C.Settler, warrior: C.Warrior, archer: C.Ranger, mage: C.Mage }[kind];
              m.gear.giveBirthGear(t, p);
              calling[kind]++;
            }
          }
          return ev ? { at: ev.at, born: ev.born?.length ?? 0 } : null;
        }, { cell: found.cell, kind });
      }
      if (!wake) { log.push(`${device} ${kind}: no wake ${await page.evaluate(() => JSON.stringify(goldfantasy.app.gameSession.game.town.giving))}`); continue; }
      const crop = async () => page.evaluate((foot) => {
        const g = goldfantasy.app.gameSession.game, s = m.geo.project(foot.x, foot.y), c = g.camera;
        return { x: (s.x - c.x) * c.zoom + g.viewWidth / 2, y: (s.y - c.y) * c.zoom + g.viewHeight / 2, zoom: c.zoom };
      }, found.foot);
      for (const mark of marks) {
        await page.evaluate((until) => {
          const g = goldfantasy.app.gameSession.game, t = g.town;
          while (t.clock() < until) { t.advance(1 / 60); goldfantasy.host.render((window.clock += 1 / 60)); }
        }, wake.at + mark);
        const c = await crop(), half = 150;
        const file = `${tag}-${device}-${kind}-${String(Math.round(mark * 100)).padStart(3, '0')}.png`;
        await page.screenshot({ path: resolve(out, file), clip: { x: Math.max(0, c.x - half), y: Math.max(0, c.y - half * 1.1), width: half * 2, height: half * 1.6 } });
        shots.push(file);
      }
      log.push(`${device} ${kind}: ${wake.born} born, zoom ${(await crop()).zoom.toFixed(2)}`);
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, `${tag}-log.txt`), log.join('\n') + '\n');
console.log(log.join('\n'));
