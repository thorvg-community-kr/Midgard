// Polluted ground in the real app: a patch that has stood a while, one browning and one living again, at zoom 2.5, 5
// and 12 on a desktop and at the widest view on a phone, in summer and under snow. Then what pollution costs: the
// frame time with and without it, staged with `pollute` and with a real horde, and the engine's own reading.
// Run from the repository root: node studies/defence/pollution.browser.mjs <label> [shots|cost]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const [label = 'after', ...parts] = process.argv.slice(2),
  wanted = parts.length ? parts : ['shots', 'cost'],
  out = resolve('artifacts/refactor/codex-incremental/defence/pollution');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const report = {};
let browser;
async function open(device) {
  const touch = device === 'phone',
    viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    goldfantasy.host.stop();
    window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n, step = 0.16) =>
    page.evaluate(({ n, step }) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const s = (window.shotClock += step);
        if (i >= n - 2) host.render(s);
        else app.render(host.width, host.height, s);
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
  await page.evaluate(async () => {
    const mods = {
      pollution: await import('/packages/engine/src/pollution.ts'),
      raids: await import('/packages/engine/src/raid-progression.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      appState: await import('/apps/web/src/native/game-app-state.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
    };
    window.mods = mods;
    mods.raids.setInvasionDials({ stream: false });
    const g = () => goldfantasy.app.gameSession.game;
    window.game = g;
    // Living again at once round `at`: the picture's side of what the engine does over time.
    window.cleanse = (at, reach) => {
      const t = g().town, p = t.pollution, size = mods.pollution.pollutionRules.cell;
      for (let cell = 0; cell < p.columns * p.rows; ++cell) {
        if (!p.polluted[cell]) continue;
        const dx = p.left + ((cell % p.columns) + 0.5) * size - at.x, dy = p.top + (Math.floor(cell / p.columns) + 0.5) * size - at.y;
        if (dx * dx + dy * dy > reach * reach) continue;
        p.level[cell] = 0;
        p.polluted[cell] = 0;
        --p.count;
        p.rowRevision[Math.floor(cell / p.columns)] = ++p.revision;
      }
    };
    window.clearAll = () => window.cleanse({ x: 0, y: 0 }, 1e6);
    window.season = (name) => {
      const t = g().town;
      t.editHour(13);
      Object.assign(t.climate(), { summer: 0, autumn: 0, snow: 0, frost: 0, night: 0, weather: 0, intensity: 0 },
        { summer: { summer: 1 }, snow: { snow: 1, frost: 0.4 }, autumn: { autumn: 1 } }[name]);
    };
    window.look = (at, zoom) => {
      const game = g(), t = game.town, odin = t.folk[0], z = zoom ?? mods.appState.widestZoom(game);
      odin.position = t.grid.nearestWalkable(at) ?? at;
      odin.path = [];
      game.camera.zoom = game.zoomGoal = z;
      const s = mods.geometry.project(at.x, at.y);
      game.camera.x = s.x;
      game.camera.y = s.y;
    };
  });
  return { page, frames, touch };
}
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  if (wanted.includes('shots'))
    for (const device of ['desk', 'phone']) {
      const { page, frames } = await open(device);
      const camp = await page.evaluate(() => { game().paused = true; return game().town.world.camp(); });
      const a = { x: camp.x + 4, y: camp.y - 2 }, b = { x: camp.x - 3, y: camp.y + 3 };
      const zooms = device === 'desk' ? [2.5, 5, 12] : [null];
      for (const season of ['summer', 'snow', 'autumn'])
        for (const zoom of season === 'autumn' ? zooms.slice(0, 1) : zooms) {
          const snow = season;
          // One patch has stood a while; then a second browns and part of the first lives again.
          await page.evaluate(({ a, snow }) => { clearAll(); season(snow); mods.pollution.pollute(game().town, a, 4.5); }, { a, snow });
          const focus = zoom === 12 ? { x: b.x + 2.6, y: b.y } : zoom === 5 ? { x: camp.x + 0.5, y: camp.y + 0.5 } : camp;
          await page.evaluate(({ focus, zoom }) => look(focus, zoom), { focus, zoom });
          await frames(20, 0.1);
          await page.evaluate(({ a, b }) => { mods.pollution.pollute(game().town, b, 3.2); cleanse({ x: a.x - 3, y: a.y + 1 }, 2.6); }, { a, b });
          await frames(4, 0.1);
          const name = `${label}-${device}-${season}-${zoom ?? 'widest'}`;
          await page.screenshot({ path: resolve(out, `${name}-changing.png`) });
          await frames(30, 0.1);
          await page.screenshot({ path: resolve(out, `${name}-settled.png`) });
          console.log('wrote', name);
        }
      await page.context().close();
    }
  if (wanted.includes('cost')) {
    const { page, frames } = await open('desk');
    // Frame time: the real loop's work for one frame, at zoom 2.5 over the camp, averaged over many frames.
    // With `pan`, Odin is carried to and fro so the view moves every frame, as it does while he walks.
    const timed = (n, pan = false, keep = false) =>
      page.evaluate(({ n, pan, keep }) => {
        const { host } = goldfantasy, times = [], odin = game().town.folk[0];
        for (let i = 0; i < n; i++) {
          // A level gained stops the game for its choice: the first card is taken, outside the timing.
          if (keep && mods.perks.pendingPerks(game().town)) mods.perks.takeOffered(game().town, 0);
          if (keep) game().paused = false;
          if (pan) odin.position = { x: odin.position.x + (Math.floor(i / 120) % 2 ? -0.04 : 0.04), y: odin.position.y };
          const t0 = performance.now();
          host.render((window.shotClock += 1 / 60));
          times.push(performance.now() - t0);
        }
        times.sort((x, y) => x - y);
        return { mean: +(times.reduce((s, x) => s + x, 0) / n).toFixed(2), p50: +times[n >> 1].toFixed(2), p95: +times[Math.floor(n * 0.95)].toFixed(2) };
      }, { n, pan, keep });
    // Bands drawn since the last call, and the milliseconds they took.
    const stats = () => page.evaluate(() => {
      const p = game().renderer.pollutionPicture, seen = (window.seenBuilds ??= { builds: 0, ms: 0 });
      const out = { builds: p.builds - seen.builds, ms: +(p.buildMs - seen.ms).toFixed(2) };
      window.seenBuilds = { builds: p.builds, ms: p.buildMs };
      out.msPerBuild = out.builds ? +(out.ms / out.builds).toFixed(3) : 0;
      return out;
    });
    await page.evaluate(() => { const c = game().town.world.camp(); look(c, 2.5); clearAll(); });
    await frames(10, 0.1);
    report.clean = await timed(240);
    report.cleanPanning = await timed(240, true);
    // Staged: a third of the play area browned, a patch browning and living again every half second.
    await page.evaluate(() => {
      const t = game().town, c = t.world.camp();
      for (let i = 0; i < 6; ++i) mods.pollution.pollute(t, { x: c.x - 8 + i * 3, y: c.y - 4 + (i % 2) * 6 }, 2.5);
    });
    await frames(20, 0.1);
    await stats();
    report.staged = await timed(240);
    report.staged.redraw = await stats();
    report.stagedPanning = await timed(240, true);
    report.stagedChanging = await page.evaluate(() => {
      const { host } = goldfantasy, t = game().town, c = t.world.camp(), times = [];
      for (let i = 0; i < 360; i++) {
        if (i % 30 === 0) {
          const k = i / 30, at = { x: c.x - 9 + (k % 6) * 3.5, y: c.y + (k % 3) * 3 - 3 };
          if (k % 2) cleanse(at, 2.5); else mods.pollution.pollute(t, at, 2.5);
        }
        const t0 = performance.now();
        host.render((window.shotClock += 1 / 60));
        times.push(performance.now() - t0);
      }
      times.sort((x, y) => x - y);
      return { mean: +(times.reduce((s, x) => s + x, 0) / times.length).toFixed(2), p95: +times[Math.floor(times.length * 0.95)].toFixed(2) };
    });
    report.stagedChanging.redraw = await stats();
    // A real horde: the stream at full flow, 160 tree children, the ground browning and living again as they fight.
    await page.evaluate(() => {
      const t = game().town, c = t.world.camp();
      clearAll();
      game().paused = false;
      // Odin is kept standing: the run would end with him and the world would stand still.
      const strike = t.strikeDown.bind(t);
      t.strikeDown = (p, ...rest) => (p === t.folk[0] ? void (p.health = 40) : strike(p, ...rest));
      for (let i = 0; i < 160; ++i) mods.sprouts.makeSprout(t, 0, t.grid.nearestWalkable({ x: c.x - 4 + (i % 10), y: c.y - 4 + Math.floor(i / 10) / 2 }));
      mods.raids.setInvasionDials({ stream: true, gap: 1, size: 20, quiet: 0 });
    });
    // A level gained stops the game for its choice: the first card is taken.
    const play = () => page.evaluate(() => {
      const t = game().town;
      for (let i = 0; i < 40 && mods.perks.pendingPerks(t); ++i) if (!mods.perks.takeOffered(t, 0)) break;
      game().paused = false;
    });
    for (let i = 0; i < 60; ++i) {
      await play();
      await frames(30, 1 / 30);
    }
    await play();
    const horde = await page.evaluate(() => {
      const t = game().town;
      return { beasts: t.beasts.filter((b) => b.health > 0).length, folk: t.folk.length, polluted: t.pollution.count, cells: t.pollution.cells, time: t.time, odin: t.folk[0].downedAt, paused: game().paused, speed: game().speed };
    });
    // The engine's reading alone: many ticks of stepPollution on the town as it stands.
    report.engine = await page.evaluate(() => {
      const t = game().town, n = 4000, t0 = performance.now();
      for (let i = 0; i < n; ++i) mods.pollution.stepPollution(t, 1 / 60);
      return { msPerTick: +((performance.now() - t0) / n).toFixed(4) };
    });
    await stats();
    const revisions = await page.evaluate(() => game().town.pollution.revision);
    report.horde = { ...horde, ...(await timed(600, false, true)) };
    report.horde.revisionsIn10s = (await page.evaluate(() => game().town.pollution.revision)) - revisions;
    report.horde.redraw = await stats();
    report.horde.after = await page.evaluate(() => {
      const t = game().town;
      return { beasts: t.beasts.filter((b) => b.health > 0).length, polluted: t.pollution.count, time: t.time };
    });
    await page.screenshot({ path: resolve(out, `${label}-horde.png`) });
    await page.context().close();
    console.log(JSON.stringify(report, null, 1));
    await writeFile(resolve(out, `${label}-cost.json`), JSON.stringify(report, null, 1));
  }
} finally {
  await browser?.close();
  await server.close();
}
