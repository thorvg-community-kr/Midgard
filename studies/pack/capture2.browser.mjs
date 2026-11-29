// Pictures of the one pool: the inventory opened from the dock and from the seat's panel (desktop 1200x760 and phone
// 390x780), resources drawn into Odin like iron to a magnet with the count over him at zoom 2.46 and 6, a builder
// receiving from Odin at a far site, and a worker taking its one to the nearer of Odin and the store.
// Run from the repository root: node studies/pack/capture2.browser.mjs [desk|touch]. Writes artifacts/refactor/opus-pack2/.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve('artifacts/refactor/opus-pack2');
await mkdir(out, { recursive: true });
const only = process.argv[2];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;

const install = async () => {
  const [geometry, catalog, sprouts, own, raids, band, ground, person] = await Promise.all([
    import('/packages/engine/src/geometry.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/odin-on-his-own.ts'),
    import('/packages/engine/src/raid-progression.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/ground-loads.ts'),
    import('/packages/engine/src/person.ts'),
  ]);
  const game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  const c = (window.cap = {
    camp: null,
    stage() {
      raids.setInvasionDials({ stream: false });
      const t = town(),
        camp = t.world.camp();
      c.camp = { ...camp };
      t.place(catalog.Structure.Camp, camp, 0);
      for (const b of t.placed) b.progress = 1;
      t.unfounded = false;
      t.reveal(camp.x, camp.y, 40);
      t.folk = t.folk.filter((p) => p === odin());
      const o = odin();
      o.position = t.grid.nearestWalkable({ x: camp.x + 2.5, y: camp.y + 2 });
      o.path = [];
      band.setShare(t, 0);
      Object.assign(t.stock(), { wood: 23, stone: 9, bones: 4, hides: 2, food: 0 });
      ++t.changes;
    },
    seat: () => town().placed[0].id,
    /** The same goods in the stores before each view, whatever the game brought meanwhile. */
    restock() {
      Object.assign(town().stock(), { wood: 23, stone: 9, bones: 4, hides: 2, food: 0, water: 0, gold: 0 });
    },
    select(id) {
      game().selectBuilding(id);
    },
    loads() {
      const t = town(),
        o = odin();
      ground.layLoad(t, t.grid.nearestWalkable({ x: o.position.x + 2.2, y: o.position.y - 0.6 }), catalog.Product.Wood, 3);
      ground.layLoad(t, t.grid.nearestWalkable({ x: o.position.x - 1.4, y: o.position.y + 1.6 }), catalog.Product.Stone, 2);
      ground.layLoad(t, t.grid.nearestWalkable({ x: o.position.x + 0.6, y: o.position.y + 2.4 }), catalog.Product.Bones, 1);
    },
    run(seconds, dt = 0.1) {
      const t = town();
      for (let left = Math.round(seconds / dt); left > 0; --left) {
        own.noteOdinInput(t);
        t.advance(dt);
      }
      if (game().guide.card) game().guide.card = null;
      c.frames(2);
    },
    frames(n) {
      // Frames a sixtieth apart: the world's picture follows the game's own clock.
      for (let i = 0; i < n; ++i) goldfantasy.host.render((window.capClock += 1 / 60));
    },
    zoom(z) {
      game().camera.zoom = z;
      game().renderer.invalidatePresentation?.();
    },
    /** A tent staked well off the seat with Odin beside it, a builder ordered to it. */
    farSite() {
      const t = town(),
        o = odin(),
        seat = t.placed[0].center;
      t.told.push('perk:set:homes');
      let at = seat;
      for (let k = 0; k < 24; ++k) {
        at = t.grid.nearestWalkable({ x: seat.x + 12 * Math.cos(Math.PI * 0.75 + k / 4), y: seat.y + 12 * Math.sin(Math.PI * 0.75 + k / 4) });
        for (let y = Math.floor(at.y) - 6; y <= Math.floor(at.y) + 7; ++y)
          for (let x = Math.floor(at.x) - 6; x <= Math.floor(at.x) + 7; ++x) if (t.world.inside(x, y)) t.world.at(x, y).trees = 0;
        ++t.changes;
        o.position = t.grid.nearestWalkable({ x: at.x + 2, y: at.y + 1 });
        if (t.place(catalog.Structure.Tent, at, 0)) break;
      }
      o.path = [];
      const p = sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: o.position.x + 2.5, y: o.position.y + 2.5 }));
      t.orderBuild([p.id], t.placed.at(-1).id);
      return p.id;
    },
    given: () => town().behaviour.poolMoves.some((m) => m.kind === 'give'),
    /** Two workers, one by Odin and one by the store, each with a wood. */
    choosers() {
      const t = town(),
        o = odin(),
        door = t.placed[0].door();
      o.position = t.grid.nearestWalkable({ x: door.x + 3, y: door.y - 3 });
      o.path = [];
      const near = sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: o.position.x + 4, y: o.position.y - 1.5 })),
        far = sprouts.makeSprout(t, sprouts.TreeSpecies.RussetFir, t.grid.nearestWalkable({ x: door.x - 1, y: door.y + 1 }));
      for (const p of [near, far]) {
        p.carriedProduct = catalog.Product.Wood;
        p.carrying = 1;
        t.haulCargo(p);
      }
      return { near: near.id, far: far.id, toOdin: near.target === -1, toStore: far.target === t.placed[0].id };
    },
    activity: (id) => person.Activity[town().person(id)?.activity ?? 0],
    controls: () => game().context.controls.filter((k) => k.enabled).map((k) => k.id),
    labels: () => game().context.controls.filter((k) => k.enabled && k.id.startsWith('inventory/')).map((k) => k.id),
  });
  void geometry;
};

try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const touch of [false, true]) {
    if (only && (only === 'touch') !== touch) continue;
    const viewport = touch ? { width: 390, height: 780 } : { width: 1200, height: 760 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      tag = touch ? 'phone' : 'desk';
    page.on('pageerror', (e) => console.log(tag, 'page error', e.message));
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.capClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n, dt = 0.16) =>
        page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.capClock += dt)); }, [n, dt]);
      const click = async (id, menu = false) => {
        const r = await page.evaluate(
          ({ id, menu }) => (menu ? goldfantasy.app.overlay : goldfantasy.app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds,
          { id, menu },
        );
        if (!r) throw Error(`no ${id}`);
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
      };
      await frames(4);
      await click('new-game', true);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(30);
      for (let i = 0; i < 6; i++) {
        const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.some((c) => c.enabled && c.id === 'guide-card/ok'));
        if (!ok) break;
        await click('guide-card/ok');
      }
      await page.evaluate(install);
      await page.evaluate(() => cap.stage());
      await page.evaluate(() => cap.run(1));
      if (!touch) await page.mouse.move(600, 200);

      // The inventory from the dock's tile.
      await page.evaluate(() => cap.restock());
      await click('odin/inventory');
      await frames(6, 0.05);
      const fromDock = await page.evaluate(() => cap.labels());
      await page.screenshot({ path: resolve(out, `${tag}-inventory-dock.png`) });
      await click('inventory/close');
      await frames(6, 0.05);
      // The same from the seat's panel.
      await page.evaluate(() => cap.select(cap.seat()));
      // The dock grows into the seat's panel: wait until it has come to rest.
      await frames(20, 0.05);
      await page.screenshot({ path: resolve(out, `${tag}-seat-panel.png`) });
      await page.evaluate(() => cap.restock());
      await click('seat/inventory');
      await frames(6, 0.05);
      const fromSeat = await page.evaluate(() => cap.labels());
      assert.deepEqual(fromSeat, fromDock, 'The same inventory from the dock and from the seat');
      await page.screenshot({ path: resolve(out, `${tag}-inventory-seat.png`) });
      await click('inventory/close');
      await frames(6, 0.05);

      if (!touch) {
        // Drawn in like iron to a magnet: lifted, hanging, pulled in; then the count over him.
        for (const zoom of [2.46, 6]) {
          await page.evaluate((z) => cap.zoom(z), zoom);
          await frames(4, 0.05);
          await page.evaluate(() => cap.loads());
          for (const [step, name] of [[0.12, 'lift'], [0.33, 'pull'], [0.07, 'pull-late'], [0.11, 'pop'], [0.2, 'count']]) {
            await page.evaluate((s) => cap.run(s, 1 / 60), step);
            await page.screenshot({ path: resolve(out, `magnet-zoom-${zoom}-${name}.png`) });
          }
          await page.evaluate(() => cap.run(1.5));
        }
        // A builder receiving from Odin at a far site.
        await page.evaluate(() => cap.zoom(3));
        await page.evaluate(() => cap.farSite());
        let given = false;
        for (let i = 0; i < 300 && !given; ++i) {
          await page.evaluate(() => cap.run(0.1, 1 / 60));
          given = await page.evaluate(() => cap.given());
        }
        assert.ok(given, 'A builder received from Odin');
        await page.evaluate(() => cap.run(0.3, 1 / 60));
        await page.screenshot({ path: resolve(out, 'builder-receives-from-odin.png') });
        await page.evaluate(() => cap.run(0.3, 1 / 60));
        await page.screenshot({ path: resolve(out, 'builder-receives-from-odin-later.png') });
        // A worker by Odin gives him its one; a worker by the store takes it there.
        await page.evaluate(() => cap.zoom(2.46));
        const chosen = await page.evaluate(() => cap.choosers());
        assert.ok(chosen.toOdin && chosen.toStore, JSON.stringify(chosen));
        await page.evaluate(() => cap.run(0.4, 1 / 60));
        await page.screenshot({ path: resolve(out, 'worker-nearer-walking.png') });
        await page.evaluate(() => cap.run(1.2, 1 / 60));
        await page.screenshot({ path: resolve(out, 'worker-nearer-given.png') });
      }
      console.log(tag, 'done');
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
