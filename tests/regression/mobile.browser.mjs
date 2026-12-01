/** Real touch input as Odin through BrowserHost; no visible windows or shared profiles. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, 'artifacts/regression/mobile');
const report = { cases: [], errors: [], passed: false };
let server, browser;
await mkdir(output, { recursive: true });
try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'mobile-probe',
        configureServer(vite) {
          vite.middlewares.use('/mobile-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/apps/web/src/native/native.css"><canvas id="world"></canvas>',
            );
          });
        },
      },
    ],
  });
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [width, height, density] of [
    [390, 844, 3], [844, 390, 1], [360, 740, 2.625], [320, 568, 2], [568, 320, 1],
  ]) {
    const renderer = 'gl';
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: density,
      reducedMotion: width === 844 ? 'no-preference' : 'reduce',
    });
    // This test pins the game's own rules: the experiments (`experiments.ts`) are off.
    await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ merge: false, randomBirth: false, mashing: false })));
    const page = await context.newPage();
    const row = { width, height, density, renderer, checks: [] };
    report.cases.push(row);
    const check = (name, actual) => {
      row.checks.push({ name, passed: !!actual });
      assert.ok(actual, name);
    };
    page.on('pageerror', (e) => report.errors.push(e.stack ?? String(e)));
    const cdp = await context.newCDPSession(page);
    const touch = (type, points) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })),
      });
    const frames = async (count = 2) =>
      page.evaluate((count) => {
        for (let i = 0; i < count; i++) {
          window.mobile.runtime.app.dirty = true;
          window.mobile.labels = [];
          window.mobile.hud = {};
          const { app, host } = window.mobile.runtime, seconds = ++window.mobile.frame / 60;
          // Advance every UI and simulation frame. Present the last two for hit geometry and the observed image.
          if (i >= count - 2) host.render(seconds);
          else app.render(host.width, host.height, seconds);
        }
      }, count);
    try {
      // The guide's cards are off by default; this check looks at them.
      await page.addInitScript(() => localStorage.setItem('midgard.guide', JSON.stringify({ focus: true, cards: true })));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/mobile-probe`);
      await page.evaluate(async (renderer) => {
        if (innerWidth === 390 || innerWidth === 568)
          (await import('/packages/localization/src/index.ts')).storeLocale('KR');
        // Guide cards are covered by guide.browser.mjs; here they would sit under the gestures.
        (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
        const [{ startNativeGame }, { Tool }, { Terrain, Layer }, { WorldMap }, { Town }, { project, Camera }, { ensureOdin }, { makeSprout, treeSpecies, firstSproutDeed }] =
          await Promise.all([
            import('/apps/web/src/native/bootstrap.ts'),
            import('/packages/engine/src/game-tools.ts'),
            import('/packages/engine/src/world-types.ts'),
            import('/packages/engine/src/world-map.ts'),
            import('/packages/engine/src/town.ts'),
            import('/packages/engine/src/geometry.ts'),
            import('/packages/engine/src/odin-player.ts'),
            import('/packages/engine/src/sprouts.ts'),
          ]);
        const runtime = await startNativeGame(
          document.querySelector('#world'),
          { titleScreen: false, world: 'Random', seed: 5 },
          renderer,
          undefined,
          false,
        );
        const game = runtime.app.game;
        game.paused = true;
        const map = WorldMap.generate(5, 32, 32),
          start = map.camp();
        for (const layer of map.layers) layer.fill(0.4);
        map.layer(Layer.Land).fill(1);
        map.layer(Layer.Ridge).fill(-1);
        map.stream = { path: [], width: [] };
        for (const tile of map.tiles)
          Object.assign(tile, { terrain: Terrain.Grass, trees: 0, wild: 0, quarried: true, dungeon: -1 });
        map.sites = [];
        map.ymir = null;
        map.fire = null;
        map.reveal(start, 100);
        game.town = new Town(map);
        game.town.scout(start.x, start.y, 100);
        game.town.editHour(12);
        // The player is Odin; two tree children stand a few steps off, clear of his first taps.
        const odin = ensureOdin(game.town);
        odin.position = { x: start.x, y: start.y };
        for (let i = 0; i < 2; i++) makeSprout(game.town, treeSpecies(map, Math.floor(start.x) + 3, Math.floor(start.y) + 3, 0), { x: start.x + 3 + i * 0.6, y: start.y + 3 });
        // As if Odin had given a tree life.
        game.town.told.push(firstSproutDeed);
        const center = project(start.x, start.y);
        game.setView(new Camera(center.x, center.y, 1.4));
        game.renderer.invalidateMap();
        window.mobile = { runtime, game, odin, Tool, frame: 0, labels: [], hud: {} };
        // Drive the real UI clock with the replay clock, including dock morphs.
        runtime.app.services.frameTime = () => window.mobile.frame / 60;
        const text = game.context.text.bind(game.context),
          control = game.context.control.bind(game.context);
        game.context.control = (...args) => {
          window.mobile.hud[args[0]] = { ...args[1] };
          return control(...args);
        };
        game.context.text = (...args) => {
          window.mobile.labels.push({ bounds: args[0], text: args[1], size: args[3] });
          return text(...args);
        };
      }, renderer);
      await frames();
      check(
        'The touch fixture is played as Odin beside two tree children',
        await page.evaluate(() => window.mobile.game.town.people().length === 3 && !!window.mobile.odin),
      );
      await page.screenshot({ path: `${output}/${width}x${height}-initial.png` });
      // On a phone the game is played upright (the user, 2026-12-01: "Just make it always played in portrait, that's
      // all."): held sideways it shows the card that asks to turn it, with the game standing still, and goes on upright.
      if (width > height) {
        check(
          'Held sideways, the card asks for the phone upright over the whole screen and nothing else of the game is laid out',
          await page.evaluate(() => {
            const g = window.mobile.game,
              card = g.context.controls.find((c) => c.id === 'turn-upright');
            return !!card && card.bounds.w === g.viewWidth && card.bounds.h === g.viewHeight &&
              !g.context.controls.some((c) => c.id.startsWith('odin/') || c.id === 'speed-toggle');
          }),
        );
        const sideways = await page.evaluate(() => {
          const g = window.mobile.game;
          g.paused = false;
          return { clock: g.town.clock(), speed: g.gameSpeed() };
        });
        await frames(30);
        check('Held sideways the game stands still', sideways.speed === 0 &&
          (await page.evaluate((clock) => window.mobile.game.town.clock() === clock, sideways.clock)));
        await page.setViewportSize({ width: height, height: width });
        await frames(30);
        check(
          'Turned upright, the card is gone and the game goes on',
          await page.evaluate((clock) => {
            const g = window.mobile.game;
            return !g.context.controls.some((c) => c.id === 'turn-upright') && g.gameSpeed() > 0 && g.town.clock() > clock &&
              g.context.controls.some((c) => c.id === 'odin/drawer-grip');
          }, sideways.clock),
        );
        await page.screenshot({ path: `${output}/${width}x${height}-turned-upright.png` });
        continue;
      }
      const y = Math.round(height * 0.46);
      await page.touchscreen.tap(width * 0.4, y);
      await frames();
      check('A tap on open ground does not walk Odin: only the joystick does', await page.evaluate(() => !window.mobile.odin.moving() && !window.mobile.game.town.odinDirection));
      const before = await page.evaluate(() => {
        const { game: g, odin } = window.mobile;
        g.town.orderStop([odin.id]);
        return { ...g.camera };
      });
      await touch('touchStart', [[width * 0.4, y]]);
      await touch('touchMove', [[width * 0.4 + 64, y + 24]]);
      await touch('touchEnd', []);
      await frames();
      const after = await page.evaluate(() => ({ ...window.mobile.game.camera }));
      check(
        'One finger never pans the map: the view stays on Odin',
        Math.abs(after.x - before.x) < 0.5 && Math.abs(after.y - before.y) < 0.5,
      );
      await page.evaluate(() => window.mobile.game.town.orderStop([window.mobile.odin.id]));
      await touch('touchStart', [
        [width * 0.35, y, 0],
        [width * 0.65, y, 1],
      ]);
      await touch('touchMove', [
        [width * 0.25, y + 8, 0],
        [width * 0.75, y + 8, 1],
      ]);
      await touch('touchEnd', []);
      await frames();
      check('Two fingers zoom the view', await page.evaluate(() => window.mobile.game.camera.zoom > 1.4));
      const button = async (id) =>
        page.evaluate((id) => {
          const c = window.mobile.game.context.controls.find((c) => c.id === id);
          if (!c) throw Error(`Missing control ${id}`);
          return {
            x: c.bounds.x + c.bounds.w / 2,
            y: c.bounds.y + c.bounds.h / 2,
            w: c.bounds.w,
            h: c.bounds.h,
          };
        }, id);
      const tapControl = async (id) => {
        const p = await button(id);
        await page.touchscreen.tap(p.x, p.y);
        await frames(16);
      };
      const clock = await button('speed-toggle');
      check('The centered clock shows only the time, Settings at its left and the time speed at its right', await page.evaluate(async () => {
        const { topBarLayout } = await import('/apps/web/src/native/mobile-layout.ts');
        const { labels, game } = window.mobile, r = game.skyBounds, bar = topBarLayout(innerWidth, true),
          speed = game.context.controls.find((c) => c.id === 'speed-toggle').bounds;
        return Math.abs(r.x + r.w / 2 - innerWidth / 2) <= 0.5 && r.h >= 44 &&
          labels.some(l => /^\d\d:\d\d$/.test(l.text) && l.size >= 16) &&
          !labels.some(l => /^Sun(set|rise) in /.test(l.text)) &&
          bar.settings.x + bar.settings.w <= r.x && bar.settings.x >= 0 && bar.settings.w >= 44 && bar.settings.h >= 44 &&
          speed.x >= r.x + r.w && speed.x + speed.w <= innerWidth && speed.w >= 44 && speed.h >= 44;
      }));
      check('The phone bounds backing pixels while HUD and touch coordinates stay in CSS pixels', await page.evaluate(() => {
        const { runtime, game } = window.mobile, canvas = document.querySelector('#world');
        const ratio = runtime.host.pixelRatio;
        return game.viewWidth === canvas.clientWidth && Math.abs(canvas.width - game.viewWidth * ratio) < 1 &&
          Math.abs(canvas.height - game.viewHeight * ratio) < 1 && ratio <= 1.75 &&
          (devicePixelRatio === 1 ? ratio === 1 : ratio > 1);
      }));
      check('HUD lettering uses the display pixels while the world keeps its rendering budget', await page.evaluate(() => {
        const world = document.querySelector('#world'), hud = document.querySelector('canvas[data-goldfantasy-hud]');
        if (devicePixelRatio === 1) return !hud && world.width === world.clientWidth;
        if (!hud) return false;
        const face = hud.getBoundingClientRect(), view = world.getBoundingClientRect();
        return hud.width === Math.round(view.width * devicePixelRatio) && hud.height === Math.round(view.height * devicePixelRatio) &&
          face.x === view.x && face.y === view.y && face.width === view.width && face.height === view.height &&
          getComputedStyle(hud).pointerEvents === 'none' && hud.getAttribute('aria-hidden') === 'true';
      }));
      check('No quest stands on the screen', await page.evaluate(() =>
        !window.mobile.game.context.controls.some((k) => /^(objectives|quest)/.test(k.id))));
      await tapControl('speed-toggle');
      await tapControl('speed-2x');
      check('The clock changes the live game speed', await page.evaluate(() => window.mobile.game.gameSpeed() === 2));
      await tapControl('speed-1x');
      await tapControl('speed-||');
      check('The same controls pause the game', await page.evaluate(() => window.mobile.game.gameSpeed() === 0));
      await page.screenshot({ path: `${output}/${width}x${height}-clock.png`, scale: 'css' });
      // The Log opens from Settings (its own button is checked with the shell below).
      await page.evaluate(() => window.mobile.runtime.app.command('guide.log'));
      await frames(16);
      const journal = await button('guide-log');
      check('The mobile Log is centered above the HUD', journal.x === width / 2 && journal.y === height / 2);
      await page.keyboard.press('Escape');
      await frames();
      if (await page.evaluate(() => window.mobile.game.timeExpanded)) await tapControl('speed-toggle');
      if (width === 390) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: true, deviceScaleFactor: 1 });
        await frames();
        check('A density-only change preserves the logical clock and refreshes the backing store',
          JSON.stringify(await button('speed-toggle')) === JSON.stringify(clock) &&
          await page.evaluate(() => document.querySelector('#world').width === window.mobile.game.viewWidth));
        await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: true, deviceScaleFactor: density });
        await frames();
      }
      if (Math.min(width, height) === 320) continue;
      await page.evaluate(() => {
        const { game: g, odin } = window.mobile,
          start = g.town.map().camp();
        g.town.orderStop([odin.id]);
        odin.position = { x: start.x, y: start.y };
        g.camera.zoom = 1.4;
      });
      await frames(40);
      check('On touch Odin stands in the middle of the view across: no buttons stand beside him',
        await page.evaluate(async () => {
          const { odinFeet } = await import('/apps/web/src/native/odin-arc.ts');
          const g = window.mobile.game;
          return Math.abs(odinFeet(g).x - g.viewWidth / 2) <= 2;
        }));
      // Moves reach the page on its next animation frame.
      const delivered = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const odinAt = () => page.evaluate(async () => {
        const { odinFeet } = await import('/apps/web/src/native/odin-arc.ts');
        const feet = odinFeet(window.mobile.game);
        return { x: feet.x, y: feet.y - 16 };
      });
      const odinControls = () => page.evaluate(() => window.mobile.game.context.controls.map((c) => c.id).filter((id) => id.startsWith('odin/')));
      /** A finger on the drawer's handle slid by `dy` (up is negative), then lifted; the drawer settles. */
      const slide = async (dy) => {
        const grip = await button('odin/drawer-grip'),
          at = { x: grip.x, y: grip.y + grip.h / 2 - 12 };
        await touch('touchStart', [[at.x, at.y, 0]]);
        await delivered();
        for (let i = 1; i <= 6; i++) {
          await touch('touchMove', [[at.x, at.y + (dy * i) / 6, 0]]);
          await delivered();
          await frames(3);
        }
        await touch('touchEnd', []);
        await delivered();
        await frames(40);
      };
      check('Closed, only the drawer\'s handle stands: nothing round Odin', JSON.stringify(await odinControls()) === '["odin/drawer-grip"]');
      // A long press on Odin is no longer the interface (the user, 2026-12-01: "a long press on the screen should not be the interface").
      const onOdin = await odinAt();
      await touch('touchStart', [[onOdin.x, onOdin.y, 0]]);
      await delivered();
      await frames(40);
      await touch('touchEnd', []);
      await delivered();
      await frames(2);
      check('A long press on Odin opens nothing', await page.evaluate(() => !window.mobile.game.arcOpen));
      // "make the UI show at the bottom when you slide"
      await slide(-160);
      check('A slide up on the handle opens the drawer at the foot of the screen', await page.evaluate(() => {
        const g = window.mobile.game, act = g.context.controls.find((c) => c.id === 'odin/act')?.bounds;
        return g.arcOpen && !!act && act.y > g.viewHeight / 2;
      }));
      for (const id of ['odin/build', 'odin/inventory', 'odin/share', 'odin/act', 'odin/drawer-grip']) {
        // Every button a finger's height; Act at least 64 wide as well.
        const r = await button(id), least = id === 'odin/act' ? 64 : 44;
        check(id + ' is a finger-sized control inside the view', r.w >= least && r.h >= 44 && r.x - r.w / 2 >= 0 && r.x + r.w / 2 <= width && r.y - r.h / 2 >= 0 && r.y + r.h / 2 <= height);
      }
      check('On touch no key is shown: no chip, no key in a word, none in the guide', await page.evaluate(async () => {
        const { guideMoment } = await import('/apps/web/src/native/guide-moments.ts');
        const { fill } = await import('/apps/web/src/native/guide-moments.ts');
        const keyed = /^([A-Z]|[1-5]|Q|F1)$|\((?:[A-Z]|[1-5]|F\d|Space|Z, X)\)|WASD|W, A, S, D|press [EQ]\b|^[EQ]  /;
        const shown = window.mobile.labels.map((l) => String(l.text));
        const told = ['odin', 'give-life'].flatMap((key) => guideMoment(key).text(window.mobile.game.town, true).map((line) => fill(line)));
        return ![...shown, ...told].some((text) => keyed.test(text));
      }));
      check('The open drawer covers neither Odin nor the top bar', await page.evaluate(async () => {
        const { lastArc, odinBody, odinFeet } = await import('/apps/web/src/native/odin-arc.ts');
        const g = window.mobile.game, arc = lastArc(g), body = odinBody(g, odinFeet(g));
        return g.context.controls.filter((c) => c.id.startsWith('odin/')).every(({ bounds: r }) =>
          r.y >= g.skyBounds.y + g.skyBounds.h && body.intersect(r).w * body.intersect(r).h === 0) && !!arc;
      }));
      // The joystick: a thumb on open ground walks Odin by how far it is pushed; a second thumb presses the drawer.
      const pad = await page.evaluate(() => {
        const g = window.mobile.game;
        for (const [fx, fy] of [[0.2, 0.75], [0.15, 0.6], [0.25, 0.85], [0.1, 0.5]]) {
          const at = { x: Math.round(innerWidth * fx), y: Math.round(innerHeight * fy) };
          if (!g.context.controlAt(at.x, at.y) && !g.renderer.pick(at)) return at;
        }
        throw Error('No open ground under the thumb');
      });
      await touch('touchStart', [[pad.x, pad.y, 0]]);
      await touch('touchMove', [[pad.x + 20, pad.y, 0]]);
      await delivered();
      const half = await page.evaluate(() => ({ way: window.mobile.game.town.odinDirection, push: window.mobile.game.town.odinPush }));
      await touch('touchMove', [[pad.x + 80, pad.y, 0]]);
      await delivered();
      const full = await page.evaluate(() => ({ way: window.mobile.game.town.odinDirection, push: window.mobile.game.town.odinPush }));
      check('A thumb pushed on open ground steers Odin that way, faster the farther it is pushed',
        !!half.way && half.push > 0 && half.push < 1 && !!full.way && full.push === undefined && full.way.x > 0);
      const shareBefore = await page.evaluate(() => window.mobile.game.town.band.share);
      // The share's slider, pressed toward its far end: more follow.
      const slider = await button('odin/share'),
        more = { x: Math.round(slider.x + slider.w / 2 - 6), y: Math.round(slider.y) };
      await touch('touchStart', [[pad.x + 80, pad.y, 0], [more.x, more.y, 1]]);
      // The second thumb is lifted; the joystick's stays down.
      await touch('touchEnd', [[more.x, more.y, 1]]);
      await delivered();
      await frames(2);
      check('A second thumb presses the drawer while the joystick still walks Odin', await page.evaluate((before) => {
        const town = window.mobile.game.town;
        return town.band.share > before && !!town.odinDirection;
      }, shareBefore));
      await touch('touchEnd', []);
      await delivered();
      await frames(2);
      check('Letting the joystick go stops Odin', await page.evaluate(() => !window.mobile.game.town.odinDirection));
      // On the right half too: anywhere on open ground is the joystick's base.
      const right = await page.evaluate(() => {
        const g = window.mobile.game;
        for (const [fx, fy] of [[0.8, 0.8], [0.85, 0.65], [0.75, 0.9], [0.9, 0.5], [0.7, 0.3]]) {
          const at = { x: Math.round(innerWidth * fx), y: Math.round(innerHeight * fy) };
          if (!g.context.controlAt(at.x, at.y) && !g.renderer.pick(at)) return at;
        }
        throw Error('No open ground on the right half');
      });
      await touch('touchStart', [[right.x, right.y, 0]]);
      await touch('touchMove', [[right.x - 60, right.y, 0]]);
      await delivered();
      check('A thumb on the right half is a joystick too', await page.evaluate(() => (window.mobile.game.town.odinDirection?.x ?? 0) < 0));
      await touch('touchEnd', []);
      await delivered();
      await frames(2);
      await page.screenshot({ path: `${output}/${width}x${height}-drawer.png` });
      // A slide down shuts it to its handle; a tap on the handle opens it again.
      await slide(160);
      check('A slide down shuts the drawer to its handle', JSON.stringify(await odinControls()) === '["odin/drawer-grip"]');
      await tapControl('odin/drawer-grip');
      await frames(40);
      check('A tap on the handle opens the drawer', await page.evaluate(() => window.mobile.game.arcOpen));
      // A new settlement can place a tent and nothing else, so the menu opens on it at once.
      await tapControl('odin/build');
      await tapControl('global/card-pick-Tent');
      check('On touch the drawer shuts for the tool in hand, leaving the map free for the finger', await page.evaluate(() =>
        !window.mobile.game.arcOpen && !window.mobile.game.context.controls.some((c) => c.id.startsWith('odin/') && c.id !== 'odin/drawer-grip')));
      check(
        'A building starts as a visible preview, with no construction placed',
        await page.evaluate(() => {
          const g = window.mobile.game;
          return !!g.touchPlacement && g.current.preview.valid && g.town.buildings().length === 0;
        }),
      );
      await page.evaluate(() => {
        const { game: g, odin } = window.mobile;
        window.mobile.stood = { ...odin.position };
        odin.position = g.town.grid.nearestWalkable({ x: odin.position.x + 11, y: odin.position.y });
      });
      await frames(4);
      check(
        'A site beyond the reach of Odin cannot be placed',
        await page.evaluate(() => {
          const g = window.mobile.game;
          return !g.current.preview.valid && !g.context.controls.find((c) => c.id === 'placement-confirm').enabled;
        }),
      );
      await page.evaluate(() => {
        window.mobile.odin.position = window.mobile.stood;
      });
      await frames(4);
      check(
        'Placement controls are at least 44 pixels and stay inside the viewport',
        await page.evaluate(() => {
          const g = window.mobile.game;
          return g.context.controls
            .filter((c) => c.id.startsWith('placement-'))
            .every(
              ({ bounds: r }) =>
                r.w >= 44 &&
                r.h >= 44 &&
                r.x >= 0 &&
                r.y >= 0 &&
                r.x + r.w <= innerWidth &&
                r.y + r.h <= innerHeight,
            );
        }),
      );
      await page.screenshot({ path: `${output}/${width}x${height}-placement.png` });
      const candidateBefore = await page.evaluate(() => ({ ...window.mobile.game.touchPlacement }));
      await tapControl('placement-rotate');
      check(
        'Releasing a touch button does not leave a focused tooltip on the map',
        await page.evaluate(() => !window.mobile.labels.some((l) => l.text === 'Rotate')),
      );
      check(
        'Rotating from the placement panel does not move the building onto the panel',
        await page.evaluate((before) => {
          const g = window.mobile.game;
          return (
            JSON.stringify(before) === JSON.stringify(g.touchPlacement) && g.town.buildings().length === 0
          );
        }, candidateBefore),
      );
      // Rotate the browser while a deliberately high candidate is selected.
      if (width === 390) {
        const camera = await page.evaluate(() => ({ ...window.mobile.game.camera }));
        // A deliberately high spot on open ground, clear of the panel beside the arc.
        const high = await page.evaluate(() => {
          const g = window.mobile.game;
          for (const y of [180, 150, 210, 240, 270])
            for (const x of [0.5, 0.3, 0.7, 0.2, 0.8].map((f) => Math.round(innerWidth * f)))
              if (!g.context.controlAt(x, y)) return { x, y };
          throw Error('No open spot high on the screen');
        });
        await page.touchscreen.tap(high.x, high.y);
        await frames(4);
        const site = await page.evaluate(() => ({ ...window.mobile.game.touchPlacement }));
        await page.setViewportSize({ width: 844, height: 390 });
        await frames(16);
        // Turned sideways the game is not laid out for it: the card asks for the phone upright and the game stands still.
        check(
          'Turned sideways mid-placement, the card asks for the phone upright, the game stands still and the chosen site is kept',
          await page.evaluate((site) => {
            const g = window.mobile.game;
            return (
              g.context.controls.some((c) => c.id === 'turn-upright') &&
              g.gameSpeed() === 0 &&
              JSON.stringify(site) === JSON.stringify(g.touchPlacement)
            );
          }, site),
        );
        await page.screenshot({ path: `${output}/rotation-placement.png` });
        await page.setViewportSize({ width, height });
        await frames(16);
        check(
          'Upright again, the card is gone and the chosen site still waits',
          await page.evaluate((site) => {
            const g = window.mobile.game;
            return !g.context.controls.some((c) => c.id === 'turn-upright') && JSON.stringify(site) === JSON.stringify(g.touchPlacement);
          }, site),
        );
        await page.evaluate((camera) => window.mobile.game.setView(camera), camera);
        await frames(4);
      }
      const target = { x: width * 0.52, y: height * 0.42 };
      await touch('touchStart', [[target.x - 15, target.y]]);
      await touch('touchMove', [[target.x, target.y + 10]]);
      await touch('touchEnd', []);
      await frames(8);
      check(
        'Moving the preview does not place the building on touch-down',
        await page.evaluate(() => window.mobile.game.town.buildings().length === 0),
      );
      const chosen = await page.evaluate(() => ({ ...window.mobile.game.touchPlacement }));
      check(
        'A valid world position enables Place',
        await page.evaluate(
          () => window.mobile.game.context.controls.find((c) => c.id === 'placement-confirm').enabled,
        ),
      );
      const confirm = await button('placement-confirm');
      await touch('touchStart', [[confirm.x, confirm.y]]);
      await frames(3);
      check(
        'The preview remains visible while holding Place',
        await page.evaluate(() => window.mobile.game.current.preview.kind !== 0),
      );
      await touch('touchEnd', []);
      await frames(16);
      row.placement = await page.evaluate(() => {
        const g = window.mobile.game;
        return {
          candidate: g.touchPlacement,
          actual: g.town.placed[0]?.center,
          status: g.status,
          problem: g.current.problem,
          tool: g.tool,
        };
      });
      check(
        'Place builds the tent at the preview location on a map without dungeons',
        await page.evaluate((at) => {
          const town = window.mobile.game.town, tent = town.placed[0];
          return town.map().dungeons().length === 0 && !!tent && Math.hypot(tent.center.x - at.x, tent.center.y - at.y) < 1;
        }, chosen),
      );
      await page.evaluate(() => {
        const g = window.mobile.game,
          tent = g.town.placed[0];
        g.town.completeConstruction();
        window.mobile.odin.position = g.town.grid.nearestWalkable(tent.door());
      });
      await frames(90);
      check('Finishing the tent offers only Campfire on touch', await page.evaluate(async () => {
        const { perkOffer } = await import('/packages/engine/src/odin-perks.ts');
        return perkOffer(window.mobile.game.town)?.cards.map(row => row.id).join(',') === 'set:campfire';
      }));
      await tapControl('perk-cards/card-0/take');
      await frames(45);
      check('Choosing Campfire puts the fire in hand', await page.evaluate(() => window.mobile.game.tool === window.mobile.Tool.Campfire));
      await page.evaluate(async () => {
        const { Structure } = await import('/packages/engine/src/building-catalog.ts');
        const town = window.mobile.game.town, at = town.placed[0].center;
        if (!town.place(Structure.Campfire, {x: at.x + 3, y: at.y + 1}, 0)) throw Error('Could not place the fire');
        town.completeConstruction();
      });
      await frames(90);
      check('Finishing the fire offers Roads', await page.evaluate(async () => {
        const { perkOffer } = await import('/packages/engine/src/odin-perks.ts');
        return perkOffer(window.mobile.game.town)?.cards[0].id === 'set:roads';
      }));
      await tapControl('perk-cards/card-0/take');
      await frames(45);
      check('Choosing Roads puts the road in hand', await page.evaluate(() => window.mobile.game.tool === window.mobile.Tool.Road));
      await page.evaluate(() => window.mobile.game.selectTool(window.mobile.Tool.Select));
      await frames(8);
      check('Nothing is opened by placing: the finished tent waits for Odin', await page.evaluate(() => window.mobile.game.selected === -1));
      // Act beside the finished tent opens it, once the drawer is open again.
      await tapControl('odin/drawer-grip');
      await frames(40);
      await tapControl('odin/act');
      check(
        'Act beside a completed Tent opens its window at the foot of the screen in the middle, with a close control',
        await page.evaluate(() => {
          const g = window.mobile.game,
            d = g.context.controls.find((c) => c.id === 'window/building')?.bounds,
            close = g.context.controls.find((c) => c.id === 'panel-close')?.bounds;
          return (
            g.selected === g.town.placed[0].id && !!d &&
            d.x >= 12 && Math.abs(d.x + d.w / 2 - g.viewWidth / 2) <= 1 && Math.abs(d.y + d.h - (g.viewHeight - 12)) < 1 &&
            !!close && close.w >= 44 && close.h >= 44
          );
        }),
      );
      // The store shares Odin's pouch: its button opens the inventory beside the arc, icons and counts within the screen.
      await tapControl('panel-close');
      // A tap on the tent itself opens its window too, the drawer shut, the window at the foot all the same.
      await tapControl('odin/drawer-grip');
      await frames(40);
      const onTent = await page.evaluate(() => {
        const g = window.mobile.game,
          tent = g.town.placed[0],
          at = g.toScreen(tent.center);
        for (let up = 0; up < 60; up += 4)
          for (const dx of [0, -8, 8]) {
            const p = { x: at.x + dx, y: at.y - up };
            const hit = g.renderer.pick(p);
            if (hit?.kind === 'building' && hit.id === tent.id && !g.context.controlAt(p.x, p.y)) return p;
          }
        return null;
      });
      check('The finished tent can be found under a finger', !!onTent);
      await page.touchscreen.tap(onTent.x, onTent.y);
      await frames(16);
      check(
        'A tap on the tent opens its window at the foot of the screen in the middle, the drawer shut',
        await page.evaluate(() => {
          const g = window.mobile.game,
            d = g.context.controls.find((c) => c.id === 'window/building')?.bounds;
          return !g.arcOpen && g.selected === g.town.placed[0].id && !!d && Math.abs(d.x + d.w / 2 - g.viewWidth / 2) <= 1 && Math.abs(d.y + d.h - (g.viewHeight - 12)) < 1;
        }),
      );
      await tapControl('panel-close');
      await tapControl('odin/drawer-grip');
      await frames(40);
      await page.evaluate(async () => {
        const { Structure } = await import('/packages/engine/src/building-catalog.ts');
        const { Building } = await import('/packages/engine/src/town-models.ts');
        const g = window.mobile.game, t = g.town, at = t.placed[0].center;
        const store = new Building(t.nextId++, Structure.Storehouse, { x: at.x - 4, y: at.y }, 0, 0);
        t.placed.push(store); ++t.changes;
        window.mobile.odin.position = t.grid.nearestWalkable(store.door());
      });
      await frames(8);
      await tapControl('odin/act');
      await tapControl('store/inventory');
      await frames(8);
      check(
        'The store panel\'s Inventory button opens the inventory on touch at the foot of the screen, clear of Act',
        await page.evaluate(() => {
          const g = window.mobile.game,
            slots = g.context.controls.filter((k) => k.enabled && /^inventory\/\d+$/.test(k.id)),
            board = g.context.controls.find((k) => k.id === 'window/inventory').bounds,
            act = g.context.controls.find((k) => k.id === 'odin/act')?.bounds,
            meet = act ? board.intersect(act) : null;
          return (
            g.inventoryOpen &&
            slots.length >= 2 &&
            slots.every((k) => k.bounds.x >= 0 && k.bounds.y >= 0 && k.bounds.x + k.bounds.w <= g.viewWidth && k.bounds.y + k.bounds.h <= g.viewHeight) &&
            Math.abs(board.y + board.h - (g.viewHeight - 12)) < 1 && Math.abs(board.x + board.w / 2 - g.viewWidth / 2) <= 1 &&
            (!meet || meet.w * meet.h === 0)
          );
        }),
      );
      await page.screenshot({ path: `${output}/${width}x${height}-stores.png` });
      await tapControl('panel-close');
      await frames(8);
      await page.evaluate(() => {
        const g = window.mobile.game;
        g.selected = -1;
        window.mobile.odin.position = g.town.grid.nearestWalkable(g.town.placed[0].door());
        g.camera.zoom = 1.2;
        g.selectTool(window.mobile.Tool.Road);
      });
      await frames(16);
      const start = { x: width * 0.35, y: height * 0.46 };
      const roadsBefore = await page.evaluate(() => window.mobile.game.town.roads().roads().length);
      await touch('touchStart', [[start.x, start.y, 0]]);
      await touch('touchMove', [[start.x + 20, start.y, 0]]);
      await touch('touchStart', [
        [start.x + 20, start.y, 0],
        [start.x + 85, start.y, 1],
      ]);
      await touch('touchMove', [
        [start.x + 10, start.y, 0],
        [start.x + 95, start.y, 1],
      ]);
      await touch('touchEnd', [[start.x + 10, start.y, 0]]);
      await touch('touchMove', [[start.x + 30, start.y, 0]]);
      await touch('touchEnd', []);
      await frames(16);
      check(
        'Pinching cancels a road stroke and ignores the remaining finger',
        await page.evaluate((n) => {
          const g = window.mobile.game;
          return g.roadPress === null && g.town.roads().roads().length === n;
        }, roadsBefore),
      );
      const line = await page.evaluate(async () => {
        const { point, add, rotated } = await import('/packages/engine/src/geometry.ts');
        const { sharpAnchor } = await import('/packages/engine/src/road-network.ts');
        const { inStakeReach } = await import('/packages/engine/src/odin-band.ts');
        const { placementMapBounds } = await import('/apps/web/src/native/mobile-layout.ts');
        const { structureSpec } = await import('/packages/engine/src/building-catalog.ts');
        const g = window.mobile.game,
          tent = g.town.placed[0],
          half = structureSpec(tent.kind).size / 2,
          area = placementMapBounds(g.viewWidth, g.viewHeight);
        const free = (p) =>
          p.x > area.x + 8 && p.x < area.x + area.w - 8 && p.y > area.y + 8 && p.y < area.y + area.h - 8 && !g.context.controlAt(p.x, p.y);
        // A road out of the tent whose first stake is within the reach of Odin and whose stroke is clear of the HUD.
        // It begins just outside the tent's square of tiles, where a road's end meets the tent wall.
        for (const length of [4, 3, 2.2])
          for (let turn = 0; turn < 8; ++turn) {
            const local = (turn * Math.PI) / 4,
              out = half / Math.max(Math.abs(Math.cos(local)), Math.abs(Math.sin(local))) + 0.4,
              way = rotated(point(1, 0), tent.angle + local),
              a = add(tent.center, point(way.x * out, way.y * out)),
              b = add(tent.center, point(way.x * (out + length), way.y * (out + length))),
              screen = { a: g.toScreen(a), b: g.toScreen(b) };
            if (inStakeReach(g.town, a) && free(screen.a) && free(screen.b) && g.town.canBuildRoad([sharpAnchor(a), sharpAnchor(b)]).ok)
              return screen;
          }
        throw Error('No road out of the tent can be drawn clear of the HUD');
      });
      await frames(16);
      await touch('touchStart', [[line.a.x, line.a.y]]);
      for (let step = 1; step <= 8; ++step)
        await touch('touchMove', [
          [line.a.x + ((line.b.x - line.a.x) * step) / 8, line.a.y + ((line.b.y - line.a.y) * step) / 8],
        ]);
      await touch('touchEnd', []);
      await frames(16);
      check(
        'A one-finger road stroke creates an actual construction request',
        await page.evaluate(
          (before) => window.mobile.game.town.roads().roads().length === before + 1,
          roadsBefore,
        ),
      );
      await page.screenshot({ path: `${output}/${width}x${height}-road.png` });
      await page.evaluate(() => window.mobile.game.selectTool(window.mobile.Tool.Road));
      await frames(16);
      await tapControl('placement-cancel');
      await tapControl('speed-toggle');
      check(
        'All time controls are visible and tappable',
        await page.evaluate(() => {
          const controls = window.mobile.game.context.controls.filter(
            (c) => c.id.startsWith('speed-') && c.id !== 'speed-toggle',
          );
          return (
            controls.length === 6 &&
            controls.every(({ bounds: r }) => r.w >= 44 && r.h >= 44 && r.x >= 0 && r.x + r.w <= innerWidth)
          );
        }),
      );
      await page.screenshot({ path: `${output}/${width}x${height}-controls.png` });
      // Exercise the same offset/size change produced by display cutout insets.
      const insetStyle = await page.addStyleTag({
        content:
          '#world{left:20px;top:16px;width:calc(100vw - 40px)!important;height:calc(100dvh - 32px)!important}',
      });
      await frames(8);
      const inset = await page.evaluate(() => {
        const g = window.mobile.game,
          r = document.querySelector('#world').getBoundingClientRect(),
          grip = g.context.controls.find((c) => c.id === 'odin/drawer-grip').bounds;
        g.town.orderStop([window.mobile.odin.id]);
        // The handle in the canvas's own coordinates, moved to the page's.
        return { at: { x: r.left + grip.x + grip.w / 2, y: r.top + grip.y + grip.h / 2 }, width: r.width, height: r.height, open: g.arcOpen };
      });
      await touch('touchStart', [[inset.at.x, inset.at.y, 0]]);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await frames(2);
      await touch('touchEnd', []);
      await frames(40);
      check(
        'A tap on the drawer\'s handle in an inset canvas finds it in the logical game viewport',
        await page.evaluate((before) => {
          const g = window.mobile.game;
          return g.arcOpen === !before.open && g.viewWidth === before.width && g.viewHeight === before.height;
        }, inset),
      );
      await insetStyle.evaluate((style) => style.remove());
    } finally {
      await page.evaluate(() => window.mobile?.runtime.dispose()).catch(() => {});
      await context.close();
    }
  }
  // Exercise the actual title and game shell as well: its Settings layer sits outside the game HUD.
  const shellContext = await browser.newContext({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  // This test pins the game's own rules: the experiments (`experiments.ts`) are off.
  await shellContext.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ merge: false, randomBirth: false, mashing: false })));
  try {
    const page = await shellContext.newPage();
    const scriptRuntimeRequests = [];
    page.on('request', request => {
      if (/\/lua[^/]*\.(wasm|mjs)(?:\?|$)/i.test(request.url())) scriptRuntimeRequests.push(request.url());
    });
    page.on('pageerror', e => report.errors.push(e.stack ?? String(e)));
    // The guide's cards are off by default; this check looks at them.
    await page.addInitScript(() => localStorage.setItem('midgard.guide', JSON.stringify({ focus: true, cards: true })));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/mobile-probe`);
    await page.evaluate(async () => {
      const { startNativeGame } = await import('/apps/web/src/native/bootstrap.ts');
      (await import('/packages/localization/src/index.ts')).storeLocale('KR');
      const { setGuidePreference } = await import('/apps/web/src/native/guide-preferences.ts');
      setGuidePreference('cards', false);
      setGuidePreference('focus', false);
      window.shell = await startNativeGame(document.querySelector('#world'), { titleScreen: true, seed: 5 }, 'gl', undefined, false);
      window.stamp = 0;
      // A brief focus between frames is enough to open a phone keyboard.
      window.textFocuses = 0;
      document.addEventListener('focusin', e => {
        if (e.target.matches('[data-goldfantasy-text-input]')) window.textFocuses++;
      });
    });
    const paint = (n = 2) => page.evaluate(n => {
      for (let i = 0; i < n; ++i) shell.host.render(window.stamp += .1);
    }, n);
    const textFocus = () => page.evaluate(() => ({
      editing: document.activeElement.matches('[data-goldfantasy-text-input]'), count: window.textFocuses,
    }));
    const tapAt = async (id, layer, fingerSized) => {
      const r = await page.evaluate(([id, layer]) => {
        const c = layer === 'overlay' ? shell.app.overlay : shell.app[layer].game.context;
        return c.controls.find(k => k.id === id)?.bounds;
      }, [id, layer]);
      assert.ok(r && r.w > 0 && r.h > 0, id + ' is on screen');
      if (fingerSized) assert.ok(r.w >= 44 && r.h >= 44, id + ' is a finger-sized button');
      await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
      await paint();
    };
    const tap = async (id, game = false) => {
      const { count } = await textFocus();
      await tapAt(id, game ? 'gameSession' : 'overlay', true);
      assert.deepEqual(await textFocus(), { editing: false, count }, id + ' must not summon the text keyboard');
    };
    await paint();
    await tap('title-settings');
    await tap('settings/close');
    await tap('map-editor');
    await page.setViewportSize({ width: 390, height: 844 });
    await paint();
    await tapAt('map-tool-1', 'editorSession');
    assert.deepEqual(await textFocus(), { editing: false, count: 0 });
    await tapAt('map-path', 'editorSession');
    assert.deepEqual(await textFocus(), { editing: true, count: 1 });
    const ime = await shellContext.newCDPSession(page);
    const syllable = String.fromCodePoint(0xd55c);
    const path = () => page.evaluate(() => shell.app.editorSession.game.atlas.path.value);
    const beforeTyping = await path();
    await ime.send('Input.imeSetComposition', { text: syllable, selectionStart: 1, selectionEnd: 1 });
    await page.setViewportSize({ width: 390, height: 520 });
    await paint();
    assert.deepEqual(await textFocus(), { editing: true, count: 1 }, 'The active field survives a keyboard-sized viewport change');
    await tapAt('map-path', 'editorSession');
    assert.deepEqual(await textFocus(), { editing: true, count: 1 }, 'Tapping the field again keeps its input session');
    await ime.send('Input.insertText', { text: syllable });
    assert.equal(await path(), beforeTyping + syllable, 'The composed syllable is committed once');
    await page.keyboard.press('Tab');
    assert.deepEqual(await textFocus(), { editing: false, count: 1 });
    await page.keyboard.press('Shift+Tab');
    assert.deepEqual(await textFocus(), { editing: true, count: 2 }, 'Tab navigation can return to the text field');
    await tap('settings');
    await tap('settings/close');
    await page.setViewportSize({ width: 390, height: 844 });
    await paint();
    await tapAt('map-tool-1', 'editorSession');
    assert.deepEqual(await textFocus(), { editing: false, count: 2 });
    await page.evaluate(() => shell.app.command('scene.title'));
    await page.setViewportSize({ width: 568, height: 320 });
    await paint();
    await tap('new-game');
    await page.evaluate(() => shell.app.command('scene.skip-saga'));
    // The game itself is played upright on a phone; Settings is checked sideways again below.
    await page.setViewportSize({ width: 390, height: 844 });
    await paint(30);
    await page.evaluate(() => { shell.app.gameSession.services.frameTime = () => window.stamp; });
    // The Log lives in Settings: its button opens it and closing Settings returns to the game.
    await tap('settings');
    // The Log is the general part's last row: scrolled to where it shows.
    await page.evaluate(() => { shell.app.settingsScroll.offset = 600; });
    await paint();
    await tap('settings/log');
    assert.ok(await page.evaluate(() => shell.app.gameSession.game.guide.logOpen && !shell.app.settingsOpen),
      'The Log opens from Settings');
    await tapAt('guide-log/close', 'gameSession', true);
    assert.ok(await page.evaluate(() => !shell.app.gameSession.game.guide.logOpen), 'Closing the Log returns to the game');
    assert.ok(await page.evaluate(() => {
      const game = shell.app.gameSession.game, town = game.town, advance = town.advance;
      const step = game.gameSpeed() / 60, ticks = [];
      town.advance = function (dt) { ticks.push(dt); return advance.call(this, dt); };
      try {
        return [30, 60, 120].every(rate => {
          ticks.length = 0;
          const start = town.clock();
          for (let i = 0; i < rate / 2; i++) shell.host.render(window.stamp += 1 / rate);
          return ticks.length === 30 && ticks.every(dt => dt === step) &&
            Math.abs(town.clock() - start - 30 * step) < 1e-6;
        });
      } finally { town.advance = advance; }
    }), 'Half a second of live play takes the same simulation steps at 30, 60 and 120 Hz');
    await tap('settings');
    await paint(8);
    const frozen = await page.evaluate(() => {
      const game = shell.app.gameSession.game, clock = game.town.clock();
      const { update, presented } = game.renderer;
      const hud = shell.host.hud.canvas, draw = hud.render;
      let updates = 0, pickFrames = 0, hudDraws = 0;
      hud.render = function (...args) { hudDraws++; return draw.apply(this, args); };
      game.renderer.update = function (...args) { updates++; return update.apply(this, args); };
      game.renderer.presented = function (...args) { pickFrames++; return presented.apply(this, args); };
      try {
        for (let i = 0; i < 30; i++) shell.host.render(window.stamp += 1 / 60);
        const idle = updates, idlePicks = pickFrames, idleHud = hudDraws, delay = shell.app.nextFrameDelay();
        shell.app.invalidatePresentation();
        shell.host.render(window.stamp += 1 / 60);
        shell.host.render(window.stamp += 1 / 60);
        return { idle, idlePicks, idleHud, redraw: updates - idle, newPicks: pickFrames - idlePicks,
          unchanged: clock === game.town.clock(), delay };
      } finally {
        game.renderer.update = update;
        game.renderer.presented = presented;
        hud.render = draw;
      }
    });
    assert.deepEqual(frozen, { idle: 0, idlePicks: 0, idleHud: 0, redraw: 1, newPicks: 1, unchanged: true, delay: 0.5 });
    assert.ok(await page.evaluate(() => {
      const { app, host } = shell, full = host.capture();
      let world;
      try { app.worldOnly(true); world = host.capture(); }
      finally { app.worldOnly(false); }
      return full.startsWith('data:image/jpeg;') && full !== world && host.capture() === full;
    }), 'A save thumbnail can omit the interface and the next capture restores the same sharp HUD');
    assert.deepEqual(scriptRuntimeRequests, [], 'Starting the title and playing requires only the rendering runtime');
    await page.setViewportSize({ width: 568, height: 320 });
    await paint(4);
    await page.screenshot({ path: output + '/settings-landscape-ko.png', scale: 'css' });
    // Save stands below the guide cards' row: scrolled to where it shows, as the Log is.
    await page.evaluate(() => { shell.app.settingsScroll.offset = 600; });
    await paint();
    await tap('settings/save');
    assert.ok(await page.evaluate(() => {
      const slots = shell.app.overlay.controls.filter(k => k.id.startsWith('settings/slot'));
      return slots.length === 9 && slots.every(({ bounds: r }) => r.w >= 44 && r.h >= 44 && r.y >= 0 && r.y + r.h <= innerHeight);
    }), 'Every save slot fits on the short landscape screen');
    await tap('settings/back');
    // Every control of every part reaches a finger's size inside the screen, scrolled to where needed.
    for (const [w, h] of [[568, 320], [844, 390], [390, 844], [360, 740], [320, 568]]) {
      await page.setViewportSize({ width: w, height: h });
      await paint(4);
      const small = await page.evaluate(() => {
        const app = shell.app, best = {};
        for (const part of ['General', 'Invasion', 'Odin']) {
          app.settingsTab = part;
          for (let offset = 0; offset <= 600; offset += 13) {
            app.settingsScroll.offset = offset;
            // These samples inspect logical control bounds across the scroll range.
            app.render(shell.host.width, shell.host.height, window.stamp += .1);
            for (const { id, bounds: r } of app.overlay.controls) {
              if (!id.startsWith('settings/') || ['settings/backdrop', 'settings/panel', 'settings/scroll'].includes(id)) continue;
              const fits = r.w >= 44 && r.h >= 44 && r.x >= 0 && r.y >= 0 && r.x + r.w <= innerWidth && r.y + r.h <= innerHeight;
              best[id] = best[id] || fits;
            }
          }
        }
        app.settingsTab = 'General';
        app.settingsScroll.offset = 0;
        shell.host.render(window.stamp += .1);
        return Object.keys(best).filter((id) => !best[id]);
      });
      assert.deepEqual(small, [], `Every settings control is finger-sized inside ${w}x${h}`);
    }
    await page.setViewportSize({ width: 568, height: 320 });
    await paint(4);
    await page.screenshot({ path: output + '/settings-general-568x320.png', scale: 'css' });
    await tap('settings/section/Invasion');
    const knob = await page.evaluate(() => shell.app.overlay.controls.find((k) => k.id === 'settings/invasion/size/more').bounds);
    const size = () => page.evaluate(async () => (await import('/packages/engine/src/raid-progression.ts')).invasionDials().size);
    const sizeBefore = await size();
    await ime.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: knob.x + knob.w / 2, y: knob.y + knob.h / 2 }] });
    for (let step = 1; step <= 6; ++step)
      await ime.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: knob.x + knob.w / 2, y: knob.y + knob.h / 2 - step * 20 }] });
    await ime.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await paint();
    assert.ok(await page.evaluate(() => shell.app.settingsScroll.offset > 60), 'A finger dragged from a button scrolls the part');
    assert.equal(await size(), sizeBefore, 'A drag that began on a button does not press it');
    await page.screenshot({ path: output + '/settings-invasion-scrolled-568x320.png', scale: 'css' });
    await tap('settings/section/General');
    await tap('settings/close');
    await page.setViewportSize({ width: 390, height: 844 });
    await paint(4);
    report.shell = 'Title, settings, save slots, game, text focus, IME composition, viewport resizing and overlapping controls passed';
  } finally {
    await shellContext.pages()[0]?.evaluate(() => window.shell?.dispose()).catch(() => {});
    await shellContext.close();
  }
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  await browser?.close();
  await server?.close();
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
