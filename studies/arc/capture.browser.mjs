// Pictures of Odin's controls: the arc beside him standing and walking, the kinds' arc, a panel open beside it (the
// build menu, a building's panel, the inventory), the tool in hand and, on touch, the joystick in use.
// Run from the repository root: node studies/arc/capture.browser.mjs [out-dir] [only-size, e.g. 390x844]
// Writes artifacts/refactor/opus-arc/<size>-<moment>.png by default.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.argv[2] ?? 'artifacts/refactor/opus-arc');
const only = process.argv[3];
// KR=1 captures in Korean: the files are named <size>-ko-<moment>.png.
const korean = !!process.env.KR;
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;

const install = async () => {
  const [catalog, sprouts, raids, band, tools, unitTypes, own] = await Promise.all([
    import('/packages/engine/src/building-catalog.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/raid-progression.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/game-tools.ts'),
    import('/packages/engine/src/unit-types.ts'),
    import('/packages/engine/src/odin-on-his-own.ts'),
  ]);
  const game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  window.cap = {
    stage() {
      raids.setInvasionDials({ stream: false });
      const t = town(),
        camp = t.world.camp();
      t.place(catalog.Structure.Camp, camp, 0);
      for (const b of t.placed) b.progress = 1;
      t.unfounded = false;
      t.reveal(camp.x, camp.y, 40);
      t.told.push('perk:type:warrior', 'perk:type:archer', 'perk:set:homes');
      const o = odin();
      o.position = t.grid.nearestWalkable({ x: camp.x + 3.5, y: camp.y + 2.5 });
      o.path = [];
      for (let i = 0; i < 9; ++i)
        sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: camp.x + 1 + (i % 3) * 0.8, y: camp.y + 4 + Math.floor(i / 3) * 0.8 }), i % 3 === 0 ? 'warrior' : i % 3 === 1 ? 'archer' : 'worker');
      unitTypes.toggleType(t, 'warrior');
      band.setShare(t, 0.5);
      ++t.changes;
    },
    run(seconds, dt = 0.1) {
      const t = town();
      for (let left = Math.round(seconds / dt); left > 0; --left) {
        own.noteOdinInput(t);
        t.advance(dt);
      }
    },
    zoom(z) {
      game().camera.zoom = z;
      game().renderer.invalidatePresentation?.();
    },
    camp() {
      game().selectBuilding(town().placed[0].id);
    },
    close() {
      game().selected = -1;
      game().selectTool(tools.Tool.Select);
      game().globalCard = -1;
    },
    tent() {
      game().selected = -1;
      game().globalCard = -1;
      game().selectTool(tools.Tool.Tent);
    },
  };
};

try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [width, height, touch] of [
    [1200, 760, false],
    [1920, 1080, false],
    [390, 844, true],
    [844, 390, true],
  ]) {
    const size = `${width}x${height}`;
    if (only && only !== size) continue;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
    if (korean) await context.addInitScript(() => localStorage.setItem('midgard.locale', 'KR'));
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log(size, 'page error', e.message));
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.capClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n, dt = 1 / 30) =>
        page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.capClock += dt)); }, [n, dt]);
      const bounds = (id, menu = false) =>
        page.evaluate(
          ({ id, menu }) => (menu ? goldfantasy.app.overlay : goldfantasy.app.gameSession.game.context).controls.find((c) => c.id === id)?.bounds,
          { id, menu },
        );
      const click = async (id, menu = false) => {
        const r = await bounds(id, menu);
        if (!r) throw Error(`no ${id}`);
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
      };
      // The interface's own animations run on the wall clock: they settle before each picture.
      const shot = async (name) => {
        await page.waitForTimeout(400);
        await frames(2);
        await page.screenshot({ path: resolve(out, `${size}-${korean ? 'ko-' : ''}${name}.png`) });
      };
      await frames(4, 0.16);
      await click('new-game', true);
      await frames(8, 0.16);
      await page.keyboard.press('Escape');
      await frames(30, 0.16);
      await page.evaluate(install);
      await page.evaluate(() => cap.stage());
      await page.evaluate(() => cap.run(1.5));
      await page.evaluate(() => cap.zoom(3.2));
      if (!touch) await page.mouse.move(width * 0.2, height * 0.3);
      await frames(40);
      await shot('hidden');
      // Q shows the arc; on touch a long press on Odin does.
      if (touch) await page.evaluate(() => (goldfantasy.app.gameSession.game.arcOpen = true));
      else await page.keyboard.press('q');
      await frames(20);
      await shot('standing');
      if (!touch) {
        // Pointer near the arc: full strength.
        const act = await bounds('odin/act');
        if (act) await page.mouse.move(act.x + act.w + 6, act.y + act.h / 2);
        await frames(10);
        await shot('standing-hover');
        await page.mouse.move(width * 0.2, height * 0.3);
        await page.keyboard.down('d');
        await page.keyboard.down('s');
        for (let i = 0; i < 12; ++i) {
          await page.evaluate(() => goldfantasy.app.gameSession.game.town.advance(1 / 30));
          await frames(1);
        }
        await shot('walking');
        await page.keyboard.up('d');
        await page.keyboard.up('s');
      } else {
        // The joystick: a thumb set down on the left half and pushed up and to the right.
        const cdp = await context.newCDPSession(page);
        const from = { x: Math.round(width * 0.14), y: Math.round(height * 0.86) };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...from, id: 0 }] });
        for (let k = 1; k <= 6; ++k)
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + k * 7, y: from.y - k * 5, id: 0 }] });
        for (let i = 0; i < 12; ++i) {
          await page.evaluate(() => goldfantasy.app.gameSession.game.town.advance(1 / 30));
          await frames(1);
        }
        await shot('joystick');
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await frames(4);
      }
      await page.evaluate(() => cap.run(0.5));
      await frames(20);
      // The build menu, by the arc's Build (the dock's on the old layout).
      await page.evaluate(() => cap.close());
      await frames(4);
      await click('odin/build');
      await frames(20);
      await shot('build-menu');
      await page.evaluate(() => cap.close());
      await frames(4);
      // The inventory, by the arc's Inventory button.
      await click('odin/inventory');
      await frames(20);
      await shot('inventory');
      if (!touch) {
        // A window is moved by its header and stays where it was put.
        const head = await bounds('panel-drag/inventory');
        if (head) {
          await page.mouse.move(head.x + 40, head.y + 12);
          await page.mouse.down();
          for (let k = 1; k <= 6; ++k) {
            await page.mouse.move(head.x + 40 - k * 40, head.y + 12 - k * 25);
            await frames(1);
          }
          await page.mouse.up();
          await frames(6);
          await shot('inventory-moved');
        }
      }
      // On touch the arc stands collapsed over the sheet: the sheet's own Close shuts it.
      await click(touch ? 'inventory/close' : 'odin/inventory');
      await frames(8);
      await page.evaluate(() => cap.camp());
      await frames(20);
      await shot('building-panel');
      await page.evaluate(() => cap.tent());
      await frames(4);
      if (!touch) await page.mouse.move(width * 0.6, height * 0.42);
      else await page.touchscreen.tap(width * 0.6, height * 0.4);
      await frames(20);
      await shot('tool-in-hand');
      await page.evaluate(() => cap.close());
      await frames(20);
      // The top bar's Settings, with the Log in it; the speeds unfolded from the hourglass.
      await click('speed-toggle');
      await frames(12);
      await shot('speeds');
      await click('speed-toggle');
      await frames(12);
      await click('settings', true);
      await frames(8);
      await page.evaluate(() => { goldfantasy.app.settingsScroll.offset = 600; });
      await frames(4);
      await shot('settings');
      await click('settings/log', true);
      await frames(12);
      await shot('log');
      console.log(size, 'done');
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
