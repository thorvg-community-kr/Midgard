// Measures how smoothly Odin, the view and the tags pinned beside him move while he walks, frame by frame, in the
// real app. Frames are shown at an even 60 a second; each is drawn at the clock the frame loop would give it: the
// moment its callback runs, a little after the frame's start (`--even` gives the frame's own start instead).
// Run from the repository root: node studies/movement/walk-shake.browser.mjs [--even] [--shots DIR]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

// --mode callback: the clock read when each 60 Hz callback runs, 0.3 to 4 ms late (the frame loop before the fix);
// frame: each frame's own start at 60 Hz; drops: the same with every ninth frame missed; 144: frames at 144 Hz.
const mode = process.argv.includes('--mode') ? process.argv[process.argv.indexOf('--mode') + 1] : 'callback',
  even = mode !== 'callback',
  shotsAt = process.argv.includes('--shots') ? resolve(process.argv[process.argv.indexOf('--shots') + 1]) : null;
if (shotsAt) await mkdir(shotsAt, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(({ even, mode }) => {
    goldfantasy.host.stop();
    window.mode = mode;
    // The opening is played at 60 a second; frames at 144 begin with the measurements.
    window.hz = 60;
    window.frameNo = Math.ceil((goldfantasy.app.lastFrame || 0) * 60) + 1;
    // A callback runs 0.3 to 4 ms after its frame begins (input, timers and the page's other work come first).
    let seed = 12345;
    window.late = () => (even ? 0 : 0.0003 + 0.0037 * ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648));
    window.frame = () => {
      if (mode === 'drops' && ++window.frameNo % 9 === 0) ++window.frameNo;
      else if (mode !== 'drops') ++window.frameNo;
      goldfantasy.host.render((window.t = window.frameNo / window.hz) + window.late());
    };
  }, { even, mode });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.frame(); }, n);
  await frames(30);
  const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
  await frames(30);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { window.frame(); return !!goldfantasy.app.gameSession?.game && goldfantasy.app.current === "Game"; }, undefined, { polling: 10, timeout: 60000 });
  await frames(300);
  for (let i = 0; i < 8; i++) {
    const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
    if (!ok) break;
    await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
    await frames(4);
  }
  await page.mouse.move(950, 595);
  // An open field, no beasts, and the hooks that record what each frame draws.
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
    const { Terrain } = await import('/packages/engine/src/world-types.ts');
    const { project } = await import('/packages/engine/src/geometry.ts');
    window.home = { ...o.position };
    if (window.mode === '144') {
      window.frameNo = Math.ceil(window.t * 144) + 1;
      window.hz = 144;
    }
    for (let y = Math.floor(o.position.y) - 40; y < o.position.y + 40; ++y)
      for (let x = Math.floor(o.position.x) - 40; x < o.position.x + 40; ++x)
        if (t.world.inside(x, y)) Object.assign(t.world.at(x, y), { terrain: Terrain.Grass, trees: 0, revealed: true, dungeon: -1 });
    ++t.changes;
    window.log = [];
    const update = g.renderer.update.bind(g.renderer);
    g.renderer.update = (...args) => {
      window.drawn = { ...t.folk[0].position };
      window.pinned = null;
      return update(...args);
    };
    const toScreen = g.toScreen.bind(g);
    // Where the interface pins its tags beside Odin this frame: its first look at a place by him after the world.
    g.toScreen = (at) => {
      const s = toScreen(at), o = t.folk[0].position;
      if (!window.pinned && Math.hypot(at.x - o.x, at.y - o.y) < 0.5) window.pinned = s;
      return s;
    };
    window.record = () => {
      const odin = t.folk[0], cam = g.camera,
        s = cam.toScreen(project(window.drawn.x, window.drawn.y), g.viewWidth, g.viewHeight),
        tag = window.pinned ?? toScreen(odin.position);
      window.log.push({ t: window.t, dir: t.odinDirection && [t.odinDirection.x.toFixed(2), t.odinDirection.y.toFixed(2)], pos: [odin.position.x.toFixed(2), odin.position.y.toFixed(2)], act: odin.activity, ordered: odin.ordered, path: odin.path.length, press: JSON.stringify(g.town && window.inputOfOdin?.()), cx: cam.x * cam.zoom, cy: cam.y * cam.zoom, ox: s.x, oy: s.y, tx: tag.x, ty: tag.y });
    };
    // Counts are of sixtieths of a second, whatever the frame rate.
    window.measured = (n) => { for (let i = 0; i < Math.round((n * window.hz) / 60); i++) { window.frame(); window.record(); } };
  });
  const setup = (zoom) => page.evaluate((zoom) => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
    t.beasts.length = 0;
    t.animals.length = 0;
    o.position = { ...window.home };
    t.orderStop([o.id]);
    o.path = [];
    g.camera.zoom = zoom;
    window.log = [];
  }, zoom);
  const stats = () => page.evaluate(() => {
    const L = window.log.slice(Math.round(window.hz / 2));
    // The change of screen velocity from one shown frame to the next, in px a sixtieth of a second: zero for a walk
    // that the eye sees as smooth, whatever the frame rate.
    const jerk = (key) => {
      let sum = 0, most = 0;
      const v = (i) => [(L[i][key + 'x'] - L[i - 1][key + 'x']) / (L[i].t - L[i - 1].t) / 60, (L[i][key + 'y'] - L[i - 1][key + 'y']) / (L[i].t - L[i - 1].t) / 60];
      for (let i = 2; i < L.length; i++) {
        const [ax, ay] = v(i - 1), [bx, by] = v(i), j = Math.hypot(bx - ax, by - ay);
        sum += j * j;
        most = Math.max(most, j);
      }
      return [Math.sqrt(sum / (L.length - 2)), most];
    };
    const speed = (() => {
      const a = L[0], b = L.at(-1);
      return Math.hypot(b.cx - a.cx, b.cy - a.cy) / (b.t - a.t);
    })();
    // The tag against Odin: how far it wanders from where it sits beside him.
    let gx = [], gy = [];
    for (const f of L) gx.push(f.tx - f.ox), gy.push(f.ty - f.oy);
    const spread = Math.hypot(Math.max(...gx) - Math.min(...gx), Math.max(...gy) - Math.min(...gy));
    return { speed: +speed.toFixed(0), view: jerk('c').map((v) => +v.toFixed(2)), odin: jerk('o').map((v) => +v.toFixed(2)), tag: jerk('t').map((v) => +v.toFixed(2)), tagOff: +spread.toFixed(2) };
  });
  const rows = [];
  const keys = { right: ['d'], 'down-right': ['s', 'd'], down: ['s'], 'down-left': ['s', 'a'], left: ['a'], 'up-left': ['w', 'a'], up: ['w'], 'up-right': ['w', 'd'] };
  for (const zoom of process.argv.includes('--only-shots') ? [] : [2.46, 6]) {
    for (const [name, held] of Object.entries(keys)) {
      await setup(zoom);
      await frames(20);
      for (const k of held) await page.keyboard.down(k);
      await page.evaluate(() => window.measured(150));
      for (const k of held) await page.keyboard.up(k);
      rows.push({ zoom, how: 'keys ' + name, ...(await stats()) });
      await frames(10);
    }
    // A held pointer that turns: the pointer circles Odin's place on screen.
    await setup(zoom);
    await frames(20);
    await page.mouse.move(480 + 188, 300);
    await page.mouse.down();
    // A drag of more than ten pixels leads him at once (the lead after a held moment runs on the wall clock).
    await page.mouse.move(480 + 200, 300);
    // The pointer moves a little every frame, as a hand does.
    for (let i = 0; i < 150; i++) {
      const a = (i / 150) * Math.PI;
      await page.mouse.move(480 + 200 * Math.cos(a), 300 - 32 + 150 * Math.sin(a));
      await page.evaluate(() => window.measured(1));
    }
    await page.mouse.up();
    rows.push({ zoom, how: 'held pointer turning', ...(await stats()) });
    // A held pointer that stays.
    await setup(zoom);
    await frames(20);
    await page.mouse.move(480 + 138, 300 + 120);
    await page.mouse.down();
    await page.mouse.move(480 + 150, 300 + 120);
    if (process.argv.includes('--trace')) console.log('pointer', await page.evaluate(() => { const g = goldfantasy.app.gameSession.game, o = g.town.folk[0]; return JSON.stringify({ mouse: g.mouse, goal: o.goal, at: o.position, dir: g.town.odinDirection, odinScreen: g.toScreen(o.position), view: [g.viewWidth, g.viewHeight] }); }));
    await page.evaluate(() => window.measured(150));
    await page.mouse.up();
    rows.push({ zoom, how: 'held pointer still', ...(await stats()) });
    if (process.argv.includes('--trace')) console.log((await page.evaluate(() => window.log.map((f, i, L) => i ? `${(f.cx - L[i - 1].cx).toFixed(2)},${(f.cy - L[i - 1].cy).toFixed(2)} o ${(f.ox - L[i - 1].ox).toFixed(2)},${(f.oy - L[i - 1].oy).toFixed(2)} ${f.dir} ${f.pos} ${f.act} ${f.ordered} ${f.path}` : ''))).join('\n'));
    // A click-walk up and to the left, clear of the quest panel.
    await setup(zoom);
    await frames(20);
    await page.mouse.move(480 - 300, 300 - 150);
    await frames(5);
    await page.mouse.click(480 - 300, 300 - 150);
    await page.evaluate((n) => window.measured(n), zoom < 3 ? 90 : 45);
    rows.push({ zoom, how: 'click-walk', ...(await stats()) });
    await frames(60);
    await page.mouse.move(950, 595);
  }
  if (shotsAt) {
    // Walking up at zoom 6 with the answer to a call pinned beside him (F with nobody to call).
    await setup(6);
    await frames(20);
    await page.keyboard.press('f');
    await page.keyboard.down('w');
    await frames(30);
    for (let i = 0; i < 36; i++) {
      await page.evaluate(() => window.frame());
      await page.screenshot({ path: resolve(shotsAt, `f${String(i).padStart(3, '0')}.png`), clip: { x: 330, y: 260, width: 300, height: 300 } });
    }
    await page.keyboard.up('w');
  }
  console.log(`clock: ${mode}; px a frame, RMS / most, of the second difference of the screen position`);
  console.log('zoom  how                      view speed px/s   view jerk      odin jerk      tag jerk      tag off odin');
  for (const r of rows)
    console.log(`${String(r.zoom).padEnd(5)} ${r.how.padEnd(24)} ${String(r.speed).padStart(6)}            ${r.view.join(' / ').padEnd(14)} ${r.odin.join(' / ').padEnd(14)} ${r.tag.join(' / ').padEnd(14)} ${r.tagOff}`);
  if (errors.length) console.log(errors);
} finally {
  await browser?.close();
  await server.close();
}
