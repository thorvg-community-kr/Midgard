/**
 * Odin's drawer on a phone and Give life held, in portrait and landscape, English and Korean; probes of the drawer's
 * slide and of the hold (touch, mouse and E). Writes captures, a probe table and a gallery to
 * artifacts/refactor/opus-touch2/.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, 'artifacts/refactor/opus-touch2');
await mkdir(output, { recursive: true });
const shots = [];
const probe = [];
const only = process.argv[2];
let server, browser;

/** Sets up a game on the founding shore with Odin beside a tree, his own acts held off (the player keeps a hand on him). */
async function stage(page, locale) {
  await page.evaluate(async (locale) => {
    (await import('/packages/localization/src/index.ts')).storeLocale(locale);
    const [{ startNativeGame }, { Tool }, { Camera, project }, { ensureOdin }, { makeSprout, treeSpecies, firstSproutDeed, canGiveLife }, { treePosition }, { setInvasionDials }, { setExperiments }] =
      await Promise.all([
        import('/apps/web/src/native/bootstrap.ts'),
        import('/packages/engine/src/game-tools.ts'),
        import('/packages/engine/src/geometry.ts'),
        import('/packages/engine/src/odin-player.ts'),
        import('/packages/engine/src/sprouts.ts'),
        import('/packages/engine/src/world-map.ts'),
        import('/packages/engine/src/raid-progression.ts'),
        import('/packages/engine/src/experiments.ts'),
      ]);
    setExperiments({ bosses: false, odinSkills: false });
    setInvasionDials({ stream: false });
    const runtime = await startNativeGame(document.querySelector('#world'), { titleScreen: false, world: 'Random', seed: 5 }, 'gl', undefined, false);
    const game = runtime.app.game,
      town = game.town,
      odin = ensureOdin(town),
      map = town.map(),
      start = map.camp();
    odin.position = town.grid.nearestWalkable(start);
    for (let i = 0; i < 4; i++)
      makeSprout(town, treeSpecies(map, Math.floor(start.x), Math.floor(start.y), 0), town.grid.nearestWalkable({ x: start.x + 2 + i * 0.6, y: start.y + 2 }));
    town.told.push(firstSproutDeed);
    town.editHour(11);
    // The player's hand stays on Odin: he takes up nothing on his own.
    Object.defineProperty(town.behaviour, 'playedAt', { get: () => town.time, set() {} });
    // Trees Odin could give life, nearest first.
    const trees = [];
    for (let y = Math.floor(start.y) - 8; y <= Math.floor(start.y) + 8; y++)
      for (let x = Math.floor(start.x) - 8; x <= Math.floor(start.x) + 8; x++) {
        if (!map.inside(x, y) || !map.at(x, y).trees || !canGiveLife(town, y * map.width() + x)) continue;
        const foot = treePosition(map, x, y, map.at(x, y).trees - 1);
        trees.push({ cell: y * map.width() + x, foot, d: Math.hypot(foot.x - odin.position.x, foot.y - odin.position.y) });
      }
    trees.sort((a, b) => a.d - b.d);
    const at = project(odin.position.x, odin.position.y);
    game.setView(new Camera(at.x, at.y, 2.6));
    window.probe = { runtime, game, town, odin, Tool, trees, frame: 0 };
    runtime.app.services.frameTime = () => window.probe.frame / 60;
  }, locale);
}
const frameDriver = (page) => (count = 2) =>
  page.evaluate((count) => {
    for (let i = 0; i < count; i++) {
      window.probe.runtime.app.dirty = true;
      const { app, host } = window.probe.runtime,
        seconds = ++window.probe.frame / 60;
      if (i >= count - 2) host.render(seconds);
      else app.render(host.width, host.height, seconds);
    }
  }, count);
/** Odin stood beside tree `k` (by its foot) and the screen point of its canopy that picks it. */
const besideTree = (page, k, off = 0.9) =>
  page.evaluate(async ([k, off]) => {
    const { project } = await import('/packages/engine/src/geometry.ts');
    const { refillMana } = await import('/packages/engine/src/odin-mana.ts');
    const { town, odin, game, trees } = window.probe;
    refillMana(town);
    const
      tree = trees.find((t, i) => i >= k && town.map().at(t.cell % town.map().width(), Math.floor(t.cell / town.map().width())).trees > 0);
    town.orderStop([odin.id]);
    odin.position = town.grid.nearestWalkable({ x: tree.foot.x - off, y: tree.foot.y + 0.4 });
    const at = project(odin.position.x, odin.position.y);
    game.camera.x = at.x;
    game.camera.y = at.y - 32;
    return tree.cell;
  }, [k, off]);
const canopyOf = (page, cell) =>
  page.evaluate(async (cell) => {
    const { project } = await import('/packages/engine/src/geometry.ts');
    const { treePosition } = await import('/packages/engine/src/world-map.ts');
    const { game, town } = window.probe,
      map = town.map(),
      x = cell % map.width(),
      y = Math.floor(cell / map.width()),
      foot = treePosition(map, x, y, map.at(x, y).trees - 1),
      s = game.camera.toScreen(project(foot.x, foot.y), game.viewWidth, game.viewHeight);
    for (let up = 8; up < 120; up += 4)
      for (const dx of [0, -6, 6]) {
        const hit = game.renderer.pick({ x: s.x + dx, y: s.y - up });
        if (hit?.kind === 'tree' && hit.id === cell && !game.context.controlAt(s.x + dx, s.y - up)) return { x: s.x + dx, y: s.y - up };
      }
    return null;
  }, cell);
const treeLeft = (page, cell) =>
  page.evaluate((cell) => {
    const map = window.probe.town.map();
    return map.at(cell % map.width(), Math.floor(cell / map.width())).trees;
  }, cell);
const children = (page) => page.evaluate(() => window.probe.town.people().length - 1);

try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'touch-drawer-probe',
        configureServer(vite) {
          vite.middlewares.use('/touch-drawer-probe', (_req, res) => {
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
  const url = `http://127.0.0.1:${server.httpServer.address().port}/touch-drawer-probe`;
  for (const [width, height] of [[390, 844], [844, 390]])
    for (const locale of ['EN', 'KR']) {
      if (only && only !== `${width}x${height}`) continue;
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const cdp = await context.newCDPSession(page);
      const touch = (type, points) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })) });
      const delivered = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const frames = frameDriver(page);
      const ids = () => page.evaluate(() => window.probe.game.context.controls.map((c) => c.id).filter((id) => id.startsWith('odin/')));
      const control = (id) =>
        page.evaluate((id) => {
          const c = window.probe.game.context.controls.find((c) => c.id === id);
          return c ? { x: c.bounds.x, y: c.bounds.y, w: c.bounds.w, h: c.bounds.h } : null;
        }, id);
      const tag = `${width}x${height}-${locale.toLowerCase()}`;
      const shot = async (name, note) => {
        const file = `${tag}-${name}.png`;
        await page.screenshot({ path: `${output}/${file}` });
        shots.push({ file, width, height, locale, name, note, controls: await ids() });
      };
      const tap = async (id) => {
        const r = await control(id);
        if (!r) throw Error(`Missing control ${id}`);
        await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        await frames(16);
      };
      const isOpen = () => page.evaluate(() => window.probe.game.arcOpen);
      /** A finger on the grip slid by `dy` in `steps` moves of `each` frames, then lifted. */
      const slide = async (dy, steps = 6, each = 2, lift = true) => {
        const g = await control('odin/drawer-grip'),
          x = g.x + g.w / 2,
          y = g.y + g.h - 14;
        await touch('touchStart', [[x, y]]);
        await delivered();
        for (let i = 1; i <= steps; i++) {
          await touch('touchMove', [[x, y + (dy * i) / steps]]);
          await delivered();
          await frames(each);
        }
        if (lift) {
          await touch('touchEnd', []);
          await delivered();
          await frames(30);
        }
      };
      /** A finger held at `p` for `seconds` of the replay clock (wobbling by `wobble`, pushed by `push` after `pushAt`). */
      const hold = async (p, seconds, { wobble = 0, push = 0, pushAt = 0.3, lift = true } = {}) => {
        await touch('touchStart', [[p.x, p.y]]);
        await delivered();
        const steps = Math.round(seconds * 12);
        for (let i = 0; i < steps; i++) {
          if (wobble) {
            const a = i * 2.4;
            await touch('touchMove', [[p.x + Math.cos(a) * wobble, p.y + Math.sin(a) * wobble]]);
            await delivered();
          }
          if (push && i === Math.round(pushAt * 12)) {
            await touch('touchMove', [[p.x + push, p.y]]);
            await delivered();
          }
          await frames(5);
        }
        const walked = await page.evaluate(() => !!window.probe.town.odinDirection);
        if (lift) {
          await touch('touchEnd', []);
          await delivered();
          await frames(4);
        }
        return walked;
      };
      try {
        await page.addInitScript(() => localStorage.setItem('midgard.guide', JSON.stringify({ focus: true, cards: false })));
        await page.goto(url);
        await stage(page, locale);
        await page.evaluate(() => (window.probe.game.paused = false));
        await frames(40);
        await shot('1-closed', 'Closed: only the handle at the bottom middle.');
        // Sliding: the finger halfway up.
        const grip = await control('odin/drawer-grip');
        await touch('touchStart', [[grip.x + grip.w / 2, grip.y + grip.h - 14]]);
        await delivered();
        for (let i = 1; i <= 4; i++) {
          await touch('touchMove', [[grip.x + grip.w / 2, grip.y + grip.h - 14 - 25 * i]]);
          await delivered();
          await frames(2);
        }
        await shot('2-sliding', 'Sliding up: the drawer follows the finger.');
        await touch('touchMove', [[grip.x + grip.w / 2, grip.y + grip.h - 14 - 160]]);
        await delivered();
        await touch('touchEnd', []);
        await delivered();
        await frames(40);
        await shot('3-open', 'Open: stats, Build, Inventory, Act, the share slider.');
        await tap('odin/build');
        await frames(20);
        await shot('4-build-sheet', 'Build from the drawer: the build sheet stands in its place.');
        await tap('panel-close');
        await frames(30);
        await shot('5-back-to-drawer', 'The build sheet closed: the drawer is back as it was.');
        await tap('odin/build');
        await frames(10);
        await tap('global/card-pick-Tent');
        await frames(30);
        await shot('6-tool-in-hand', 'The tent in hand: the drawer closes to its handle, the placement panel stands.');
        await tap('placement-cancel');
        await frames(20);

        // Give life held on a tree.
        const cell = await besideTree(page, 0);
        await frames(30);
        const p = await canopyOf(page, cell);
        if (!p) throw Error('No canopy to press');
        await touch('touchStart', [[p.x, p.y]]);
        await delivered();
        const moments = [0.4, 0.65, 0.9, 1.1];
        let clock = 0;
        for (const [i, t] of moments.entries()) {
          const n = Math.round((t - clock) * 60);
          await frames(n);
          clock = t;
          await shot(`7-hold-${i + 1}`, `A finger held on the tree, ${t} s in.`);
        }
        await touch('touchEnd', []);
        await delivered();
        await frames(30);
        await shot('8-given', 'Held to the end: the tree folded into its children.');
        const cell2 = await besideTree(page, 1);
        await frames(30);
        const p2 = await canopyOf(page, cell2);
        if (p2) {
          await touch('touchStart', [[p2.x, p2.y]]);
          await delivered();
          await frames(45);
          await shot('9-cancel-held', 'A second tree held 0.75 s.');
          await touch('touchEnd', []);
          await delivered();
          await frames(3);
          await shot('10-cancel-easing', 'Let go: it eases back a flat step at a time.');
          await frames(30);
          await shot('11-cancel-back', 'Back to its colour; nothing given.');
        }

        if (locale === 'EN') {
          // The slide, probed.
          const row = { kind: 'slide', size: `${width}x${height}`, cases: [] };
          const reset = async (open) => {
            await page.evaluate((open) => (window.probe.game.arcOpen = open), open);
            await frames(60);
          };
          const run = async (name, open, act) => {
            await reset(open);
            await act();
            row.cases.push({ name, from: open ? 'open' : 'closed', now: (await isOpen()) ? 'open' : 'closed' });
          };
          await run('tap on the handle', false, () => tap('odin/drawer-grip'));
          await run('tap on the handle', true, () => tap('odin/drawer-grip'));
          await run('slide up 40 px slowly', false, () => slide(-40, 8, 4));
          await run('slide up 140 px slowly', false, () => slide(-140, 8, 4));
          await run('quick flick up 30 px', false, () => slide(-30, 2, 1));
          await run('slide down 140 px slowly', true, () => slide(140, 8, 4));
          await run('slide down 40 px slowly', true, () => slide(40, 8, 4));
          await run('quick flick down 30 px', true, () => slide(30, 2, 1));
          // A finger on the open drawer's board is no joystick.
          await reset(true);
          const board = await control('odin/drawer');
          await touch('touchStart', [[board.x + board.w - 20, board.y + board.h - 12]]);
          await touch('touchMove', [[board.x + board.w - 80, board.y + board.h - 12]]);
          await delivered();
          await frames(4);
          const walked = await page.evaluate(() => !!window.probe.town.odinDirection);
          await touch('touchEnd', []);
          await delivered();
          row.cases.push({ name: 'a finger pushed on the open drawer', from: 'open', now: walked ? 'walks Odin' : 'no joystick' });
          probe.push(row);

          // The hold on touch, probed.
          const life = { kind: 'hold', size: `${width}x${height}`, input: 'touch', cases: [] };
          await reset(false);
          const tryHold = async (name, k, how) => {
            const c = await besideTree(page, k);
            await frames(20);
            const at = await canopyOf(page, c);
            if (!at) return life.cases.push({ name, result: 'no canopy found' });
            const before = { trees: await treeLeft(page, c), kids: await children(page) };
            const walked = await how(at);
            await frames(70);
            const after = { trees: await treeLeft(page, c), kids: await children(page) };
            life.cases.push({ name, given: after.trees < before.trees, children: after.kids - before.kids, joystick: walked });
            await page.evaluate(() => { window.probe.town.odinDirection = undefined; window.probe.town.orderStop([window.probe.odin.id]); });
          };
          await tryHold('held still 1.3 s', 2, (at) => hold(at, 1.3));
          await tryHold('tap (0.1 s)', 3, (at) => hold(at, 0.1));
          await tryHold('held 0.6 s, let go', 3, (at) => hold(at, 0.6));
          await tryHold('held 1.3 s wobbling 6 px', 3, (at) => hold(at, 1.3, { wobble: 6 }));
          await tryHold('held, pushed 30 px at 0.3 s', 4, (at) => hold(at, 1.3, { push: 30 }));
          await tryHold('pushed 30 px at once (joystick)', 4, (at) => hold(at, 1.0, { push: 30, pushAt: 0 }));
          probe.push(life);
        }
      } finally {
        if (errors.length) probe.push({ size: tag, errors });
        await page.evaluate(() => window.probe?.runtime.dispose()).catch(() => {});
        await context.close();
      }
    }

  // Mouse and E on a desktop.
  if (!only || only === 'desk') {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const frames = frameDriver(page);
    try {
      await page.goto(url);
      await stage(page, 'EN');
      await page.evaluate(() => (window.probe.game.paused = false));
      await frames(30);
      const life = { kind: 'hold', size: '1280x800', input: 'mouse and E', cases: [] };
      const tryHold = async (name, k, how, off = 0.9) => {
        const c = await besideTree(page, k, off);
        await frames(20);
        const at = await canopyOf(page, c);
        if (!at) return life.cases.push({ name, result: 'no canopy found' });
        const before = { trees: await treeLeft(page, c), kids: await children(page) };
        await how(at);
        await frames(70);
        const after = { trees: await treeLeft(page, c), kids: await children(page) };
        life.cases.push({ name, given: after.trees < before.trees, children: after.kids - before.kids });
      };
      const mouseHold = async (at, seconds) => {
        await page.mouse.move(at.x, at.y);
        await frames(2);
        await page.mouse.down();
        await frames(Math.round(seconds * 60));
        await page.mouse.up();
        await frames(2);
      };
      const keyHold = async (seconds) => {
        await page.keyboard.down('e');
        await frames(Math.round(seconds * 60));
        await page.keyboard.up('e');
        await frames(2);
      };
      await tryHold('mouse held 1.2 s on the tree', 0, (at) => mouseHold(at, 1.2));
      await tryHold('mouse click (one frame)', 1, (at) => mouseHold(at, 0.02));
      await tryHold('mouse held 0.5 s, let go', 1, (at) => mouseHold(at, 0.5));
      await tryHold('E held 1.2 s', 1, async (at) => { await page.mouse.move(at.x, at.y); await keyHold(1.2); });
      await tryHold('E tapped', 2, async (at) => { await page.mouse.move(at.x, at.y); await keyHold(0.02); });
      await tryHold('E held 0.5 s, let go', 2, async (at) => { await page.mouse.move(at.x, at.y); await keyHold(0.5); });
      // A tree farther off: he walks to it, and the hold begins when he is there if the button is still down.
      await tryHold('mouse held 3.5 s on a tree 4 tiles off', 3, (at) => mouseHold(at, 3.5), 4);
      await tryHold('mouse held 0.6 s on a tree 4 tiles off', 4, (at) => mouseHold(at, 0.6), 4);
      probe.push(life);
    } finally {
      if (errors.length) probe.push({ size: 'desk', errors });
      await page.evaluate(() => window.probe?.runtime.dispose()).catch(() => {});
      await context.close();
    }
  }
  await writeFile(`${output}/captures.json`, JSON.stringify({ shots, probe }, null, 2));
  console.log(JSON.stringify(probe, null, 2));
} finally {
  await browser?.close();
  await server?.close();
}
