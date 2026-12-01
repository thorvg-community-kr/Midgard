// Measures how smoothly Odin's ravens move on screen while he walks (the user, 2026-12-02: "The ravens jitter"), in the
// real app, by the frame loop of `studies/movement/walk-shake.browser.mjs`: the second difference of each raven's
// screen position, beside Odin's own. A held foe kept within their reach keeps them flying; `--calm` leaves them be,
// so they settle on his shoulder and the ground. Shots of a walk go to `--shots DIR`.
// Run from the repository root: node studies/odin-ravens/jitter.browser.mjs [--calm] [--shots DIR]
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
    const exp = await import('/packages/engine/src/experiments.ts');
    exp.setExperiments({ ...exp.experimentDefaults(), odinSkills: true });
    for (let i = 0; i < 5; i++) t.told.push('perk:odinskill:ravens');
    window.flight = await import('/packages/native-renderer/src/odin-raven-flight.ts');
    window.rows = await import('/packages/engine/src/odin-skill-rows.ts');
    window.personModule = await import('/packages/engine/src/person.ts');
    window.ravenAt = (i) => {
      const r = window.flight.ravenDrawn(g.renderer, i);
      return r ? g.camera.toScreen(project(r.at.x, r.at.y, r.lift), g.viewWidth, g.viewHeight) : { x: NaN, y: NaN };
    };
    window.record = () => {
      const a = window.ravenAt(0), b = window.ravenAt(1);
      const odin = t.folk[0], cam = g.camera,
        s = cam.toScreen(project(window.drawn.x, window.drawn.y), g.viewWidth, g.viewHeight),
        tag = window.pinned ?? toScreen(odin.position);
      window.log.push({ t: window.t, dir: t.odinDirection && [t.odinDirection.x.toFixed(2), t.odinDirection.y.toFixed(2)], pos: [odin.position.x.toFixed(2), odin.position.y.toFixed(2)], act: odin.activity, ordered: odin.ordered, path: odin.path.length, press: JSON.stringify(g.town && window.inputOfOdin?.()), cx: cam.x * cam.zoom, cy: cam.y * cam.zoom, ox: s.x, oy: s.y, tx: tag.x, ty: tag.y, ax: a.x, ay: a.y, bx: b.x, by: b.y });
    };
    // Counts are of sixtieths of a second, whatever the frame rate.
    window.measured = (n) => { for (let i = 0; i < Math.round((n * window.hz) / 60); i++) { window.frame(); window.record(); } };
  });
  const calm = process.argv.includes('--calm');
  const setup = (zoom) => page.evaluate(({ zoom, calm }) => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
    t.beasts.length = 0;
    t.animals.length = 0;
    o.position = { ...window.home };
    t.orderStop([o.id]);
    o.path = [];
    g.camera.zoom = zoom;
    window.log = [];
    // A foe held still at four tiles, moved along with him each frame, keeps the ravens in the air; out of their aim
    // by health so no feather ends it.
    window.keepFoe = () => {
      if (calm) return;
      let m = t.beasts.find((b) => b.id === 999999);
      if (!m) {
        m = new window.personModule.Monster(999999, 0, { ...o.position });
        m.raider = true; m.bornAt = -1; m.health = m.vigor = 1e9; m.strength = 0;
        t.beasts.push(m);
      }
      m.position = { x: o.position.x + 3, y: o.position.y - 3 };
      m.path = [];
      window.rows.holdFast(m, t.time + 1);
    };
    const frame = window.frame;
    window.frame = () => { window.keepFoe(); frame(); };
  }, { zoom, calm });
  const stats = () => page.evaluate(() => {
    const L = window.log.slice(Math.round(window.hz / 2)).filter((f) => Number.isFinite(f.ax));
    const jerk = (key) => {
      let sum = 0, most = 0;
      const v = (i) => [(L[i][key + 'x'] - L[i - 1][key + 'x']) / (L[i].t - L[i - 1].t) / 60, (L[i][key + 'y'] - L[i - 1][key + 'y']) / (L[i].t - L[i - 1].t) / 60];
      for (let i = 2; i < L.length; i++) {
        const [ax, ay] = v(i - 1), [bx, by] = v(i), j = Math.hypot(bx - ax, by - ay);
        sum += j * j;
        most = Math.max(most, j);
      }
      return [Math.sqrt(sum / Math.max(1, L.length - 2)), most].map((x) => +x.toFixed(2));
    };
    return { frames: L.length, odin: jerk('o'), ravenA: jerk('a'), ravenB: jerk('b') };
  });
  const rows = [];
  const keys = { right: ['d'], down: ['s'], 'up-left': ['w', 'a'], 'down-right': ['s', 'd'] };
  for (const zoom of process.argv.includes('--only-shots') ? [] : [2.46, 6]) {
    for (const [name, held] of Object.entries(keys)) {
      await setup(zoom);
      await frames(240);
      for (const k of held) await page.keyboard.down(k);
      await page.evaluate(() => window.measured(180));
      for (const k of held) await page.keyboard.up(k);
      rows.push({ zoom, how: 'keys ' + name, ...(await stats()) });
      await frames(10);
    }
  }
  if (shotsAt) {
    await setup(4);
    await frames(240);
    await page.keyboard.down('d');
    for (let i = 0; i < 24; i++) {
      await page.evaluate(() => { window.frame(); window.frame(); });
      await page.screenshot({ path: resolve(shotsAt, `f${String(i).padStart(3, '0')}.png`), clip: { x: 180, y: 60, width: 600, height: 480 } });
    }
    await page.keyboard.up('d');
  }
  console.log(`ravens ${calm ? 'calm (settling)' : 'in a fight (flying)'}; px a frame, RMS / most, of the second difference of the screen position`);
  for (const r of rows) console.log(`${String(r.zoom).padEnd(5)} ${r.how.padEnd(16)} frames ${r.frames}  odin ${r.odin.join(' / ')}  raven A ${r.ravenA.join(' / ')}  raven B ${r.ravenB.join(' / ')}`);
  if (errors.length) console.log(errors);
} finally {
  await browser?.close();
  await server.close();
}
