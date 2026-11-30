// What the view shows at the edge of the play area, in the real app: Odin in the middle, on the shore by the World
// Tree and a step inside each entry, at the widest and the usual zoom; and the frame time at the shore and an entry.
// Run from the repository root: node studies/defence/edge-views.browser.mjs <tag> [desk|phone] [seed ...]
// Pictures and edge-views.json go to artifacts/refactor/codex-incremental/defence/edge/<tag>/.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const [tag = 'now', ...rest] = process.argv.slice(2),
  devices = ['desk', 'phone'].filter((d) => !rest.some((a) => ['desk', 'phone'].includes(a)) || rest.includes(d)),
  seeds = rest.filter((a) => /^\d+$/.test(a)).map(Number),
  out = resolve('artifacts/refactor/codex-incremental/defence/edge', tag);
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const report = [];
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const seed of seeds.length ? seeds : [5])
    for (const device of devices) {
      const touch = device === 'phone',
        viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
      const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0); });
      const frames = (n, step = 0.16) => page.evaluate(({ n, step }) => {
        const { host, app } = goldfantasy;
        for (let i = 0; i < n; i++) { const s = (window.shotClock += step); if (i >= n - 2) host.render(s); else app.render(host.width, host.height, s); }
      }, { n, step });
      const bounds = (id, menu = false) => page.evaluate(({ id, menu }) => {
        const app = goldfantasy.app;
        return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
      }, { id, menu });
      const click = async (id, menu = false) => {
        const r = await bounds(id, menu);
        if (!r) return false;
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
        return true;
      };
      await frames(4);
      await click('new-game', true);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(30);
      for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
      if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
      const info = await page.evaluate(async () => {
        const area = await import('/packages/engine/src/play-area.ts'),
          raids = await import('/packages/engine/src/raid-progression.ts'),
          encounters = await import('/packages/engine/src/town-encounters.ts'),
          state = await import('/apps/web/src/native/game-app-state.ts');
        const g = goldfantasy.app.gameSession.game, t = g.town, a = area.playArea(t.world);
        raids.setInvasionDials({ stream: false });
        // The usual view: four wheel notches in from the widest.
        window.edge = { raids, encounters, g, widest: state.widestZoom(g), usual: state.widestZoom(g) * Math.pow(state.GameAppState.zoomStep, 4) };
        window.odinTo = (at) => { const o = t.folk[0]; o.position = t.grid.nearestWalkable(at); o.path = []; o.ordered = false; };
        window.zoomTo = (z) => { g.camera.zoom = z; g.zoomGoal = z; };
        const c = t.world.camp(), places = [{ name: 'middle', at: c }];
        if (a.shore) places.push({ name: 'shore', at: a.shore });
        a.entries.forEach((e, i) => {
          const d = Math.hypot(c.x - e.gate.x, c.y - e.gate.y) || 1;
          places.push({ name: `entry${i}`, at: { x: e.gate.x + ((c.x - e.gate.x) / d) * 2.2, y: e.gate.y + ((c.y - e.gate.y) / d) * 2.2 } });
        });
        return { places, widest: window.edge.widest, usual: window.edge.usual };
      });
      const zooms = [['wide', info.widest], ['usual', info.usual]];
      const timing = async () => page.evaluate(() => {
        const m = globalThis.__ThorVGModule, gl = typeof m?.ctx?.finish === 'function' ? m.ctx : null, times = [];
        for (let i = 0; i < 150; i++) {
          const from = performance.now();
          goldfantasy.host.render((window.shotClock += 1 / 60));
          gl?.finish();
          if (i >= 30) times.push(performance.now() - from);
        }
        times.sort((a, b) => a - b);
        return { median: +times[times.length >> 1].toFixed(2), p95: +times[Math.floor(times.length * 0.95)].toFixed(2), gl: !!gl };
      });
      for (const place of info.places)
        for (const [zoom, value] of zooms) {
          await page.evaluate(({ at, value }) => { odinTo(at); zoomTo(value); }, { at: place.at, value });
          await frames(40);
          for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
          await frames(2);
          const file = `${device}-s${seed}-${place.name}-${zoom}.png`;
          await page.screenshot({ path: resolve(out, file) });
          const row = { seed, device, place: place.name, zoom, value, file, camera: await page.evaluate(() => ({ x: edge.g.camera.x, y: edge.g.camera.y })) };
          if (zoom === 'wide' && (place.name === 'shore' || place.name === 'entry0') && device === 'desk') row.frame = await timing();
          report.push(row);
        }
      // Creatures walking in from the land beyond at an entry.
      const entry = info.places.find((p) => p.name === 'entry1') ?? info.places.find((p) => p.name.startsWith('entry'));
      if (entry) {
        await page.evaluate(({ at, value }) => { odinTo(at); zoomTo(value); edge.raids.setInvasionDials({ stream: true }); edge.encounters.sendGroupNow(edge.g.town); }, { at: entry.at, value: info.widest });
        await frames(60);
        for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
        await frames(2);
        const file = `${device}-s${seed}-creatures-wide.png`;
        await page.screenshot({ path: resolve(out, file) });
        report.push({ seed, device, place: 'creatures', file });
      }
      if (errors.length) console.log(`${device} s${seed} page errors:`, errors.slice(0, 5));
      await context.close();
    }
  await writeFile(resolve(out, 'edge-views.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.filter((r) => r.frame), null, 1));
  console.log('wrote', out);
} finally {
  await browser?.close();
  await server.close();
}
