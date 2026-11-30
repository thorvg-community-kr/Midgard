// Where the horde comes in on the screen, in the real app: a new game from the title as the player starts it (the
// designed world), desktop 1440x900, the scripted player of `studies/play` playing five minutes. Every hostile creature
// is tracked from where it was born to where it first stood in the play area, by the nearest way in's gate; each
// minute the screen is captured, and at the end (the world paused, Odin set by each and put
// back after) looking at the one way and at each way shaping closed, with where they were born and where they came
// in written to `marks-*.json` for `lower-left-marks.py`.
// Run from the repository root: node studies/defence/lower-left.browser.mjs [minutes]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.env.DEFENCE_SHOTS ?? 'artifacts/refactor/opus-onegate/lower-left');
await mkdir(out, { recursive: true });
const minutes = Number(process.argv[2] ?? 5), tag = process.env.DEFENCE_TAG ?? 'now';
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const viewport = { width: 1440, height: 900 };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // No seed in the address: the title's Start New Game makes the world the player gets.
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n, step = 0.16) =>
    page.evaluate(({ n, step }) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const seconds = (window.shotClock += step);
        if (i >= n - 2) host.render(seconds);
        else app.render(host.width, host.height, seconds);
      }
    }, { n, step });
  const bounds = (id, menu = false) =>
    page.evaluate(({ id, menu }) => {
      const app = goldfantasy.app;
      return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
    }, { id, menu });
  const click = async (id, menu = false) => {
    const r = await bounds(id, menu);
    if (!r) return false;
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await frames(2);
    return true;
  };
  await frames(4);
  await click('new-game', true);
  await frames(8);
  await page.keyboard.press('Escape');
  await frames(30);
  await page.mouse.move(viewport.width - 60, viewport.height - 40);
  for (let i = 0; i < 10 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
  const info = await page.evaluate(async () => {
    window.game = () => goldfantasy.app.gameSession.game;
    window.mods = {
      area: await import('/packages/engine/src/play-area.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
      state: await import('/apps/web/src/native/game-app-state.ts'),
      names: await import('/packages/engine/src/thought-names.ts'),
    };
    const { startPlay } = await import('/studies/play/player.ts');
    const g = game(), t = g.town, area = mods.area.playArea(t.world);
    window.player = startPlay(t, g);
    window.begun = t.time;
    window.tracks = new Map();
    window.track = () => {
      const t = game().town, area = mods.area.playArea(t.world);
      for (const m of t.beasts) {
        if (m.health <= 0 || m.animal !== null && !m.raider) continue;
        let r = tracks.get(m.id);
        if (!r) tracks.set(m.id, (r = { born: { ...m.position }, raider: !!m.raider, rank: m.rank, level: m.level, kind: mods.names.thoughtName(t.world.dungeons(), m), at: +((t.time - begun) / 60).toFixed(2) }));
        if (!r.came && mods.area.inPlay(t.world, m.position)) {
          r.came = { ...m.position };
          const gaps = area.entries.map((e) => Math.hypot(e.gate.x - r.came.x, e.gate.y - r.came.y));
          r.by = gaps.indexOf(Math.min(...gaps));
          r.last = r.outside ?? r.born;
        }
        if (!mods.area.inPlay(t.world, m.position)) r.outside = { ...m.position };
      }
    };
    return { seed: t.world.seed(), camp: t.world.camp(), way: area.way, entries: area.entries, box: area.box, beastsAtStart: t.beasts.length };
  });
  console.log('world', JSON.stringify(info));
  const screenOf = () =>
    page.evaluate(() => {
      const g = game(), cam = g.camera, host = goldfantasy.host;
      return { x: cam.x, y: cam.y, zoom: cam.zoom, w: host.width, h: host.height };
    });
  const shots = [];
  for (let minute = 1; minute <= minutes; ++minute) {
    await page.evaluate((minute) => {
      const g = game(), t = g.town;
      while (t.time - begun < minute * 60) {
        t.advance(0.1);
        g.dispatchWork();
        track();
        if (!player.step(0.1)) break;
      }
      const zoom = mods.state.widestZoom(g);
      g.camera.zoom = zoom;
      g.zoomGoal = zoom;
    }, minute);
    await frames(10);
    const file = `${tag}-min${minute}-screen.png`;
    await page.screenshot({ path: resolve(out, file) });
    shots.push({ file, camera: await screenOf(), odin: await page.evaluate(() => game().town.folk[0].position) });
  }
  // Looking at the one way, and at each way shaping closed: Odin set a few steps inside it, the world paused.
  const was = await page.evaluate(async () => {
    const g = game(), t = g.town, o = t.folk[0], was = { ...o.position };
    const { shapingOf } = await import('/packages/engine/src/shore-shaping.ts');
    const area = mods.area.playArea(t.world), c = t.world.camp(), gate = area.entries[area.way]?.gate;
    window.looks = [['way', gate], ...(shapingOf(t.world)?.closed ?? []).map((way, k) => [`closed${k}`, way.gate])].filter(([, g]) => g);
    g.paused = true;
    return was;
  });
  const looks = await page.evaluate(() => looks.map(([name]) => name));
  for (let k = 0; k < looks.length; ++k) {
    await page.evaluate((k) => {
      const g = game(), t = g.town, o = t.folk[0], c = t.world.camp(), gate = looks[k][1], d = Math.hypot(gate.x - c.x, gate.y - c.y) || 1, inward = k === 0 ? 5 : 3;
      o.position = t.grid.nearestWalkable({ x: gate.x + ((c.x - gate.x) / d) * inward, y: gate.y + ((c.y - gate.y) / d) * inward });
      o.path = [];
      const zoom = mods.state.widestZoom(g);
      g.camera.zoom = g.zoomGoal = zoom;
    }, k);
    await frames(30);
    await page.screenshot({ path: resolve(out, `${tag}-look-${looks[k]}.png`) });
  }
  const whole = null, camera = await screenOf();
  const tracks = await page.evaluate((was) => {
    const o = game().town.folk[0];
    o.position = was;
    game().paused = false;
    return [...tracks.values()];
  }, was);
  const by = {};
  for (const r of tracks) by[r.by ?? 'not yet'] = (by[r.by ?? 'not yet'] ?? 0) + 1;
  console.log('came in by entry', JSON.stringify(by), 'elite', tracks.filter((r) => r.level > 1).length, 'errors', errors.slice(0, 3));
  await writeFile(resolve(out, `marks-${tag}.json`), JSON.stringify({ info, whole, camera, shots, tracks }, null, 1));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
