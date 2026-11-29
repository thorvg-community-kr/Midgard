// Measures how the view, Odin on screen and the tags pinned beside him move while the player zooms, frame by frame,
// in the real app: wheel notches, quick notches, small touchpad deltas and a pinch, with Odin standing and walking,
// the pointer in the middle and off to a side, at 60 and 144 frames a second.
// Run from the repository root: node studies/camera/zoom-shake.browser.mjs [OUT.json] [--shots DIR]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null,
  shotsAt = process.argv.includes('--shots') ? resolve(process.argv[process.argv.indexOf('--shots') + 1]) : null;
if (shotsAt) await mkdir(shotsAt, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const rows = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const hz of [60, 144]) {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 })).newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
    await page.evaluate(() => {
      goldfantasy.host.stop();
      window.frameNo = Math.ceil((goldfantasy.app.lastFrame || 0) * 60) + 1;
      window.hz = 60;
      window.frame = () => goldfantasy.host.render((window.t = ++window.frameNo / window.hz));
    });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.frame(); }, n);
    await frames(30);
    const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await frames(30);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => { window.frame(); return goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None'; }, undefined, { polling: 10, timeout: 60000 });
    await frames(120);
    for (let i = 0; i < 8; i++) {
      const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
      if (!ok) break;
      await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
      await frames(4);
    }
    // An open field, a few tree children by Odin (the drawing cuts), the hooks that record each frame.
    await page.evaluate(async (hz) => {
      const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
      const { Terrain } = await import('/packages/engine/src/world-types.ts');
      const { project } = await import('/packages/engine/src/geometry.ts');
      const { makeSprout, TreeSpecies } = await import('/packages/engine/src/sprouts.ts');
      const figure = await import('/packages/native-renderer/src/sprout-figure.ts');
      // The cut the renderer draws: held across the line where the build has it, else the plain one.
      const cutOf = (zoom, count) => (window.cutNow = figure.sproutViewCutHeld ? figure.sproutViewCutHeld(zoom, count, window.cutNow ?? null) : figure.sproutViewCut(zoom, count));
      for (let y = Math.floor(o.position.y) - 30; y < o.position.y + 30; ++y)
        for (let x = Math.floor(o.position.x) - 30; x < o.position.x + 30; ++x)
          if (t.world.inside(x, y)) Object.assign(t.world.at(x, y), { terrain: Terrain.Grass, trees: (x + y) % 7 === 0 ? 1 : 0, revealed: true, dungeon: -1 });
      ++t.changes;
      t.beasts.length = 0;
      for (let i = 0; i < 3; i++) makeSprout(t, TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: o.position.x + 1.5 + i * 0.4, y: o.position.y - 1 }));
      window.home = { ...o.position };
      window.log = [];
      const update = g.renderer.update.bind(g.renderer);
      g.renderer.update = (...a) => { window.drawn = { ...o.position }; window.pinned = null; return update(...a); };
      const toScreen = g.toScreen.bind(g);
      g.toScreen = (at) => {
        const s = toScreen(at);
        if (!window.pinned && Math.hypot(at.x - o.position.x, at.y - o.position.y) < 0.5) window.pinned = s;
        return s;
      };
      window.record = () => {
        const cam = g.camera, s = cam.toScreen(project(window.drawn.x, window.drawn.y), g.viewWidth, g.viewHeight);
        window.log.push({ t: window.t, zoom: cam.zoom, cx: cam.x, cy: cam.y, ox: s.x, oy: s.y, tx: window.pinned?.x ?? NaN, ty: window.pinned?.y ?? NaN, cut: cutOf(cam.zoom, t.folk.length - 1) });
      };
      window.measured = (n) => { for (let i = 0; i < Math.round((n * window.hz) / 60); i++) { window.frame(); window.record(); } };
      window.frameNo = Math.ceil(window.t * hz) + 1;
      window.hz = hz;
    }, hz);
    const setup = (zoom) => page.evaluate((zoom) => {
      const g = goldfantasy.app.gameSession.game, o = g.town.folk[0];
      o.position = { ...window.home };
      g.town.orderStop([o.id]);
      g.camera.zoom = zoom;
      if ('zoomGoal' in g) g.zoomGoal = -1;
      for (let i = 0; i < 90; i++) window.frame();
      window.log = [];
    }, zoom);
    const stats = () => page.evaluate(() => {
      const L = window.log;
      let steps = 0, biggest = 0, reversals = 0, jump = 0, path = 0, tagWobble = 0;
      const cuts = [];
      let lastDx = 0, lastDy = 0;
      for (let i = 1; i < L.length; i++) {
        const a = L[i - 1], b = L[i], step = Math.abs(Math.log(b.zoom / a.zoom));
        if (step > 1e-6) steps++;
        biggest = Math.max(biggest, step);
        const dx = b.ox - a.ox, dy = b.oy - a.oy;
        jump = Math.max(jump, Math.hypot(dx, dy));
        path += Math.hypot(dx, dy);
        if ((Math.abs(dx) > 0.3 && Math.abs(lastDx) > 0.3 && Math.sign(dx) !== Math.sign(lastDx)) || (Math.abs(dy) > 0.3 && Math.abs(lastDy) > 0.3 && Math.sign(dy) !== Math.sign(lastDy))) reversals++;
        if (Math.abs(dx) > 0.3) lastDx = dx;
        if (Math.abs(dy) > 0.3) lastDy = dy;
        if (Number.isFinite(b.tx)) tagWobble = Math.max(tagWobble, Math.hypot(b.tx - b.ox - (a.tx - a.ox) * (b.zoom / a.zoom), b.ty - b.oy - (a.ty - a.oy) * (b.zoom / a.zoom)));
        if (b.cut !== a.cut) cuts.push(`${a.cut}>${b.cut}@${b.zoom.toFixed(2)}`);
      }
      const first = L[0], last = L.at(-1);
      return {
        zoom: `${first.zoom.toFixed(2)}>${last.zoom.toFixed(2)}`,
        zoomFrames: steps, zoomStep: +(biggest * 100).toFixed(1),
        odinJump: +jump.toFixed(1), odinReversals: reversals,
        odinPath: +path.toFixed(0), odinNet: +Math.hypot(last.ox - first.ox, last.oy - first.oy).toFixed(0),
        tagWobble: +tagWobble.toFixed(1), cuts: cuts.join(' '),
      };
    });
    const at = { middle: [600, 380], side: [1000, 200] };
    const cases = [
      ['notch in', async (p) => { await page.mouse.move(...p); await page.mouse.wheel(0, -100); }],
      ['notch out', async (p) => { await page.mouse.move(...p); await page.mouse.wheel(0, 100); }],
      ['four quick notches in', async (p) => { await page.mouse.move(...p); for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -100); await page.evaluate(() => window.measured(3)); } }],
      ['trackpad in', async (p) => { await page.mouse.move(...p); for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, -9); await page.evaluate(() => window.measured(1)); } }],
      ['pinch out', async (p) => {
        await page.evaluate((p) => { for (let i = 0; i < 12; i++) { goldfantasy.app.event({ type: 'Gesture', x: p[0], y: p[1], pointerType: 'touch', gesture: { dx: 0, dy: 0, scale: 0.97 } }); window.frame(); window.record(); } }, p);
      }],
    ];
    for (const walking of [false, true])
      for (const [where, p] of Object.entries(at))
        for (const [name, act] of cases) {
          if (name === 'pinch out' && walking) continue;
          await setup(name.includes('out') ? 6 : 3);
          if (walking) await page.keyboard.down('d');
          await page.evaluate(() => window.measured(10));
          await act(p);
          await page.evaluate(() => window.measured(60));
          if (walking) await page.keyboard.up('d');
          const row = { hz, walking, where, case: name, ...(await stats()) };
          rows.push(row);
          console.log(JSON.stringify(row));
        }
    // The drawing cuts across the whole range, zoomed out notch by notch from the closest.
    await setup(12);
    await page.mouse.move(600, 380);
    for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, 100); await page.evaluate(() => window.measured(6)); }
    const range = { hz, walking: false, where: 'middle', case: 'range out', ...(await stats()) };
    rows.push(range);
    console.log(JSON.stringify(range));
    if (shotsAt && hz === 60) {
      await setup(3);
      await page.mouse.move(1000, 200);
      let n = 0;
      for (let k = 0; k < 3; k++) {
        await page.mouse.wheel(0, -100);
        for (let i = 0; i < 14; i++) {
          await page.evaluate(() => window.frame());
          await page.screenshot({ path: resolve(shotsAt, `f${String(n++).padStart(3, '0')}.png`), clip: { x: 300, y: 130, width: 600, height: 500 } });
        }
      }
    }
    await page.context().close();
  }
  if (out) await writeFile(out, JSON.stringify(rows, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
