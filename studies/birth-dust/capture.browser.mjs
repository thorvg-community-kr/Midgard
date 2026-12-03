// A tree given life in the real app, frame by frame at a close zoom round the newborn: a worker and three fighters, the
// small cloud of the ground's dust they stand up in and the gilt leaves rising (`smallCloud` in footfall-dust.ts, the
// `birth-leaf` burst in world-sprouts.ts), desktop and phone.
//   node studies/birth-dust/capture.browser.mjs [--out dir] [--tag name] [--cache dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  outAt = args.indexOf('--out'),
  tagAt = args.indexOf('--tag'),
  tag = tagAt >= 0 ? args[tagAt + 1] : 'after',
  cacheAt = args.indexOf('--cache'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/birth-dust');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve(cacheAt >= 0 ? args[cacheAt + 1] : '.vite-birthdust'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const log = [];
// Seconds after the tree gives way at which a frame is kept.
const marks = [0.1, 0.2, 0.3, 0.42, 0.55, 0.7, 0.85, 1.0, 1.3];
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
        person: await import('/packages/engine/src/person.ts'), kinds: await import('/packages/engine/src/unit-types.ts'),
        pouch: await import('/packages/engine/src/odin-pouch.ts'), catalog: await import('/packages/engine/src/building-catalog.ts'),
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
    // Close whatever the choices opened (the build menu, a tool) and clear the notices.
    for (let i = 0; i < 3; ++i) { await page.keyboard.press('Escape'); await frames(4); }
    await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; g.town.notices.length = 0; g.noticeFeed = []; });
    if (!phone) await page.mouse.move(8, 8);
    const used = [];
    // A worker, then fighters as the toggle makes them (their kind drawn by lot), paid from the stores.
    for (const [n, kind] of ['worker', 'fighter', 'fighter', 'fighter'].entries()) {
      const found = await page.evaluate(({ used, phone }) => {
        const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk.find((p) => p.name === 'Odin') ?? t.folk[0], w = t.world.width();
        t.beasts.length = 0;
        t.giving = null;
        let best = null, gap = 1e9;
        for (let y = 0; y < t.world.height(); ++y) for (let x = 0; x < w; ++x) {
          const n = t.world.at(x, y).trees;
          if (!n || used.includes(y * w + x) || !m.sprouts.canGiveLife(t, y * w + x)) continue;
          const f = m.map.treePosition(t.world, x, y, n - 1), d = Math.hypot(f.x - o.position.x, f.y - o.position.y);
          const stand = t.grid.nearestWalkable({ x: f.x - 1.1, y: f.y + 0.3 });
          if (d < gap && Math.hypot(stand.x - f.x, stand.y - f.y) < 1.4) [best, gap] = [{ cell: y * w + x, foot: f, stand }, d];
        }
        if (!best) return null;
        o.position = best.stand;
        o.path = [];
        o.purse = 0;
        g.zoomGoal = phone ? 4.5 : 7;
        return best;
      }, { used, phone });
      if (!found) { log.push(`${device} ${kind}: no tree`); continue; }
      used.push(found.cell);
      await frames(50);
      const shots = [];
      const ok = await page.evaluate(({ cell, kind }) => {
        const t = goldfantasy.app.gameSession.game.town;
        t.giving = null;
        m.kinds.chooseBirth(t, kind);
        m.pouch.intoPool(t, m.catalog.Product.Wood, 20);
        m.pouch.intoPool(t, m.catalog.Product.Stone, 10);
        return m.sprouts.beginGiveLife(t, cell);
      }, { ...found, kind });
      if (!ok) { log.push(`${device} ${kind}: could not give life`); continue; }
      // Mash until the tree gives way.
      let wake = null;
      for (let k = 0; k < 400 && !wake; ++k) {
        wake = await page.evaluate(({ cell }) => {
          const g = goldfantasy.app.gameSession.game, t = g.town;
          if (t.giving) m.sprouts.pressGiveLife(t, cell);
          const before = t.nextTreeEvent;
          t.advance(1 / 60);
          goldfantasy.host.render((window.clock += 1 / 60));
          const ev = t.timberEvents.find((e) => e.serial >= before && e.kind === m.person.TreeWorkKind.Wake);
          return ev ? { at: ev.at, born: ev.born?.length ?? 0, ids: [...(ev.born ?? [])] } : null;
        }, { cell: found.cell });
      }
      if (!wake) { log.push(`${device} ${kind}: no wake ${await page.evaluate(() => JSON.stringify(goldfantasy.app.gameSession.game.town.giving))}`); continue; }
      // Round where the newborn stood up (it comes out a little way from the tree and may walk off after), in CSS pixels.
      const stood = await page.evaluate(({ foot, born }) => {
        const child = born.map((id) => goldfantasy.app.gameSession.game.town.person(id)).find(Boolean);
        return child ? { ...child.position } : foot;
      }, { foot: found.foot, born: wake.ids });
      const crop = async () => page.evaluate((at) => {
        const g = goldfantasy.app.gameSession.game, s = m.geo.project(at.x, at.y), c = g.camera, k = innerWidth / g.viewWidth;
        return { x: ((s.x - c.x) * c.zoom + g.viewWidth / 2) * k, y: ((s.y - c.y) * c.zoom + g.viewHeight / 2) * k, zoom: c.zoom };
      }, stood);
      for (const mark of marks) {
        await page.evaluate((until) => {
          const g = goldfantasy.app.gameSession.game, t = g.town;
          // The app advances the world as it renders, so what is drawn is what the engine holds (no stepping beside it).
          for (let i = 0; i < 600 && t.clock() < until; ++i) goldfantasy.host.render((window.clock += 1 / 60));
        }, wake.at + mark);
        const c = await crop(), half = 150;
        const file = `${tag}-${device}-${kind}${n || ''}-${String(Math.round(mark * 100)).padStart(3, '0')}.png`;
        await page.screenshot({ path: resolve(out, file), clip: { x: Math.max(0, c.x - half), y: Math.max(0, c.y - half * 1.1), width: half * 2, height: half * 1.6 } });
        shots.push(file);
      }
      log.push(`${device} ${kind}${n || ''}: ${wake.born} born (${await page.evaluate((ids) => ids.map((id) => m.kinds.unitTypeOf(goldfantasy.app.gameSession.game.town.person(id))).join(' '), wake.ids)}), zoom ${(await crop()).zoom.toFixed(2)}`);
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, `${tag}-log.txt`), log.join('\n') + '\n');
console.log(log.join('\n'));
