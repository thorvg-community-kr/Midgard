// A quiet settlement at the usual zoom in the real app: six tents and a campfire, 30 tree children (the settlement of
// `quiet.ts`), played through day 1 into its quiet night; then a group of raiders sent at it and a strip of the
// fighting kinds running out to it with their dust.
//   node studies/idle-home/capture.browser.mjs <tag> [seed]   (writes artifacts/refactor/idle-home/<tag>-*.png)
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const tag = process.argv[2] ?? 'after', seed = Number(process.argv[3] ?? 5),
  out = resolve('artifacts/refactor/idle-home');
await mkdir(out, { recursive: true });
const viewport = { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 }),
    page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n, step = 1 / 30) =>
    page.evaluate(({ n, step }) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const seconds = (window.shotClock += step);
        if (i >= n - 2) host.render(seconds);
        else app.render(host.width, host.height, seconds);
      }
    }, { n, step });
  const click = async (id, menu = false) => {
    const r = await page.evaluate(({ id, menu }) => {
      const app = goldfantasy.app;
      return (menu ? app.overlay : app.gameSession?.game?.context)?.controls.find((c) => c.enabled && c.id === id)?.bounds;
    }, { id, menu });
    if (!r) return false;
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await frames(2);
    return true;
  };
  await frames(4);
  for (let i = 0; i < 60 && !(await click('new-game', true)); i++) await frames(10);
  for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) {
    await page.keyboard.press('Escape');
    await frames(10);
  }
  await frames(20);
  await page.mouse.move(viewport.width - 60, viewport.height - 40);
  // The settlement of `quiet.ts`, then day 1 and into its night, the world advanced by hand.
  const setUp = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
    const sprouts = await import('/packages/engine/src/sprouts.ts'), S = (await import('/packages/engine/src/building-catalog.ts')).Structure;
    const rounds = await import('/packages/engine/src/raid-rounds.ts'), state = await import('/apps/web/src/native/game-app-state.ts');
    window.N = { rounds, state, monsters: await import('/packages/engine/src/town-monsters.ts'), area: await import('/packages/engine/src/play-area.ts'),
      events: await import('/packages/engine/src/combat-events.ts') };
    const camp = t.grid.nearestWalkable(t.world.camp());
    const list = [S.Tent, S.Tent, S.Campfire, S.Tent, S.Tent, S.Tent, S.Tent];
    for (let i = 0, placed = 0; i < 1500 && placed < list.length; ++i) {
      const r = 3 + 7 * Math.sqrt(i / 1500);
      if (t.place(list[placed], { x: camp.x + Math.cos(i * 2.39996) * r, y: camp.y + Math.sin(i * 2.39996) * r }, 0)) placed++;
    }
    for (const b of t.placed) b.progress = 1;
    for (const id of ['homes', 'type:warrior', 'type:archer', 'type:mage', 'type:breaker']) t.told.push(`perk:${id.includes(':') ? id : `set:${id}`}`);
    const kinds = ['worker', 'warrior', 'archer', 'worker', 'breaker', 'mage', 'warrior', 'worker', 'archer', 'warrior'];
    for (let i = 0; i < 30; ++i) {
      const spread = 2 + 0.45 * Math.sqrt(i);
      sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable({ x: camp.x + Math.cos(i * 2.4) * spread, y: camp.y + Math.sin(i * 2.4) * spread }), kinds[i % kinds.length]);
    }
    ++t.changes;
    window.camp = camp;
    const fire = t.placed.find((b) => b.kind === S.Campfire).center;
    o.position = t.grid.nearestWalkable({ x: fire.x + 2.5, y: fire.y + 2.5 });
    o.path = [];
    const z = state.widestZoom(g) * Math.pow(state.GameAppState.zoomStep, 4);
    g.camera.zoom = g.zoomGoal = z;
    for (let i = 0; i < 4000; ++i) {
      t.advance(0.1); g.dispatchWork();
      if (o.health < 0.6) o.health = 1;
      const out = rounds.roundOutlook(t);
      if (i > 300 && out?.phase === 'night' && out.left === 0 && out.since > 18) return { at: i, phase: out.phase, round: out.round };
    }
    return { phase: rounds.roundOutlook(t)?.phase };
  });
  console.log(tag, 'quiet', JSON.stringify(setUp));
  const step = (seconds) => page.evaluate((seconds) => {
    const g = goldfantasy.app.gameSession.game;
    for (let i = 0; i < seconds * 10; ++i) { g.town.advance(0.1); g.dispatchWork(); }
  }, seconds);
  await frames(40);
  await page.screenshot({ path: resolve(out, `${tag}-quiet-1.png`) });
  await step(6);
  await frames(30);
  await page.screenshot({ path: resolve(out, `${tag}-quiet-2.png`) });
  // The same moment at the widest view, the whole settlement in it.
  await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; window.usualZoom = g.camera.zoom; g.camera.zoom = g.zoomGoal = window.N.state.widestZoom(g); });
  await frames(30);
  await page.screenshot({ path: resolve(out, `${tag}-quiet-wide.png`) });
  await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; g.camera.zoom = g.zoomGoal = window.usualZoom; });
  // Day 1 begun, in its light: a group set seven tiles out from the camp toward the way in, Odin at the camp; the
  // fighting kinds about their homes run out to it.
  await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, { area, monsters, events, rounds } = window.N, a = area.playArea(t.world), gate = a.entries[a.way].gate;
    rounds.callRound(t);
    for (let i = 0; i < 40; ++i) { t.advance(0.1); g.dispatchWork(); }
    const group = monsters.sendRanks(t, a.way, Array.from({ length: 6 }, () => events.MonsterRank.Grunt));
    const d = { x: gate.x - camp.x, y: gate.y - camp.y }, l = Math.hypot(d.x, d.y);
    group.forEach((m, k) => { m.position = t.grid.nearestWalkable({ x: camp.x + (d.x / l) * (7 + (k % 3) * 0.6) + (k - 2.5) * 0.4 * (d.y / l), y: camp.y + (d.y / l) * (7 + (k % 3) * 0.6) - (k - 2.5) * 0.4 * (d.x / l) }); m.path = []; });
    const o = t.folk[0];
    o.position = t.grid.nearestWalkable({ x: camp.x + (d.x / l) * 2, y: camp.y + (d.y / l) * 2 });
    o.path = [];
  });
  await frames(20, 1 / 60);
  // The strip: every fifth of a second as the world goes on at 60 ticks a second, the frames between rendered.
  for (let k = 0; k < 10; ++k) {
    await page.evaluate(() => {
      const g = goldfantasy.app.gameSession.game, { host, app } = goldfantasy;
      for (let i = 0; i < 12; ++i) {
        g.town.advance(1 / 60); g.dispatchWork();
        const seconds = (window.shotClock += 1 / 60);
        if (i >= 10) host.render(seconds); else app.render(host.width, host.height, seconds);
      }
    });
    await page.screenshot({ path: resolve(out, `${tag}-run-${k}.png`), clip: { x: 240, y: 110, width: 960, height: 560 } });
  }
  console.log(tag, 'errors', JSON.stringify(errors.slice(0, 5)));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
