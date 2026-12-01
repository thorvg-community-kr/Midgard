// The rounds' experiment in the real app: the scripted player of `studies/play` with the placing player of
// `measure.ts` ("place"), a capture at each dawn, mid-day, each day held and each night, then a real drag of a tree
// child by mouse or by finger and a check that it was placed.
//   node studies/rounds/play.browser.mjs <desk|phone> <seed> [minutes] [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  device = args[0] ?? 'desk',
  seed = Number(args[1] ?? 5),
  minutes = Number(args[2] ?? 8),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-rounds/shots');
await mkdir(out, { recursive: true });
const touch = device === 'phone',
  viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  tag = `${device}-s${seed}`;
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 }),
    page = await context.newPage(),
    errors = [];
  await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ rounds: true, merge: false, randomBirth: false, mashing: false })));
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
  for (let i = 0; i < 60 && !(await click('new-game', true)); i++) await frames(10);
  for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) {
    await page.keyboard.press('Escape');
    await frames(10);
  }
  await frames(30);
  if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game;
    const { startPlay } = await import('/studies/play/player.ts');
    const t = g.town;
    window.r = {
      rounds: await import('/packages/engine/src/raid-rounds.ts'),
      roles: await import('/packages/engine/src/night-roles.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      area: await import('/packages/engine/src/play-area.ts'),
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      types: await import('/packages/engine/src/unit-types.ts'),
      odin: await import('/packages/engine/src/odin-player.ts'),
      geo: await import('/packages/engine/src/geometry.ts'),
      catalog: await import('/packages/engine/src/building-catalog.ts'),
      faction: await import('/packages/engine/src/faction.ts'),
    };
    const R = window.r, area = R.area.playArea(t.world), gate = area.entries[area.way]?.gate;
    const home = () => t.placed.find((b) => R.faction.isPlayerBuilding(b) && b.built() && b.kind === R.catalog.Structure.Tent)?.center ?? t.world.camp();
    const neck = () => {
      const h = home();
      return t.grid.nearestWalkable(R.geo.point(h.x + (gate.x - h.x) * 0.45, h.y + (gate.y - h.y) * 0.45));
    };
    window.placeLine = () => {
      const at = neck(), h = home(), along = Math.atan2(gate.y - h.y, gate.x - h.x),
        kids = t.folk.filter((p) => R.sprouts.isSprout(p) && p.health > 0 && !t.band.has(p.id)),
        fighters = kids.filter(R.types.isFighterType), workers = kids.filter((p) => !R.types.isFighterType(p)),
        chosen = [...fighters, ...workers.slice(0, Math.floor(workers.length / 2))];
      chosen.forEach((p, i) => {
        const row = Math.floor(i / 8), col = (i % 8) - 3.5;
        R.roles.placeUnit(t, p.id, R.geo.point(at.x - Math.cos(along) * row * 0.8 + Math.cos(along + Math.PI / 2) * col * 0.75,
          at.y - Math.sin(along) * row * 0.8 + Math.sin(along + Math.PI / 2) * col * 0.75));
      });
    };
    window.player = startPlay(t, g, false, { formAt: () => {
      const o = R.rounds.roundOutlook(t);
      return o && (o.phase === 'round' || o.phase === 'dusk') ? neck() : null;
    } });
    window.begun = t.time;
    window.placedFor = -1;
  });
  // Plays until `seconds` pass or the rounds reach `want` (a phase change worth a picture); returns the outlook.
  const play = (seconds, want) =>
    page.evaluate(({ seconds, want }) => {
      const g = goldfantasy.app.gameSession.game, t = g.town, R = window.r, until = t.time + seconds;
      let was = R.rounds.roundOutlook(t)?.phase;
      while (t.time < until) {
        if (R.perks.perkOffer(t)) window.player.step(0);
        if (R.odin.odinOf(t).downedAt >= 0) return { fallen: true };
        t.advance(0.1);
        g.dispatchWork();
        window.player.step(0.1);
        const o = R.rounds.roundOutlook(t);
        // At dawn the player prepares (the scripted player gives life and stakes as it can) and stops here when `want` is
        // 'ready', a dawn twelve seconds old (the first thirty), for the picture of its button.
        if (want === 'ready' && o?.phase === 'dawn' && o.since >= (o.round ? 12 : 30)) break;
        if (want && want !== 'ready' && o && was && o.phase !== was && o.phase === want) break;
        was = o?.phase;
      }
      const o = R.rounds.roundOutlook(t);
      return { at: +((t.time - window.begun) / 60).toFixed(2), ...o, felled: t.chronicle.monstersSlain, level: R.odin.odinOf(t).level, kids: R.sprouts.sproutCount(t), placed: R.roles.placedSpots(t).size };
    }, { seconds, want });
  const log = [];
  const shot = async (name) => {
    await frames(12);
    await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) });
  };
  // Places the line at the field's neck and begins the day, as the player would at the end of a dawn.
  const begin = () => page.evaluate(() => {
    const t = goldfantasy.app.gameSession.game.town;
    window.placeLine();
    return window.r.rounds.beginDay(t);
  });
  // A new game opens at night, by starlight, before its first dawn.
  await frames(10);
  await page.screenshot({ path: resolve(out, `${tag}-a0-first-night.png`) });
  let shots = 0;
  while (shots < 16) {
    const dawn = await play(minutes * 60, 'ready');
    log.push(dawn);
    console.log(tag, 'dawn', JSON.stringify(dawn));
    if (dawn.fallen || dawn.at >= minutes) break;
    await shot(`d${dawn.round + 1}-a-dawn`);
    await begin();
    await play(40, null);
    await shot(`d${dawn.round + 1}-b-day`);
    // Dusk: the flow stops and what is left is fought on into the night.
    await play(400, 'dusk');
    await play(12, null);
    // Still fighting after dusk: the night's battle, seen twice.
    const night = await play(0.1, null);
    await shot(`d${dawn.round + 1}-c-night${night.left ? '-battle' : ''}`);
    if (night.left) {
      await play(15, null);
      await shot(`d${dawn.round + 1}-c-night-battle-2`);
    }
    const held = await play(400, 'night');
    log.push(held);
    await shot(`d${dawn.round + 1}-d-held`);
    shots += 4;
  }
  // Any level cards still open are taken first, as the player would.
  await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; for (let i = 0; i < 20 && window.r.perks.perkOffer(t); ++i) window.player.step(0); });
  await frames(30);
  // A real drag: the nearest unplaced tree child to the middle of the screen is taken up and let go a little farther.
  const pick = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, R = window.r;
    const list = t.folk.filter((p) => R.sprouts.isSprout(p) && p.health > 0 && !R.roles.placedAt(t, p.id))
      .map((p) => ({ id: p.id, s: g.camera.toScreen(R.geo.project(p.position.x, p.position.y), g.viewWidth, g.viewHeight) }))
      .filter((u) => u.s.x > 40 && u.s.x < g.viewWidth - 100 && u.s.y > 140 && u.s.y < g.viewHeight - 140)
      .sort((a, b) => Math.hypot(a.s.x - g.viewWidth / 2, a.s.y - g.viewHeight / 2) - Math.hypot(b.s.x - g.viewWidth / 2, b.s.y - g.viewHeight / 2))
      // Not on Odin, whose long press a finger there keeps.
      .filter((u) => { const o = R.odin.odinOf(t), os = g.camera.toScreen(R.geo.project(o.position.x, o.position.y), g.viewWidth, g.viewHeight); return Math.hypot(u.s.x - os.x, u.s.y - os.y) > 75; });
    const zoom = g.camera.zoom;
    if (!list.length) return null;
    // Where it is let go: open ground of the play area three tiles from it, away from Odin, on the screen.
    const p = t.person(list[0].id), o = R.odin.odinOf(t), dx = p.position.x - o.position.x, dy = p.position.y - o.position.y, n = Math.hypot(dx, dy) || 1;
    let drop = null;
    for (let turn = 0; turn < 12 && !drop; ++turn) {
      const a = Math.atan2(dy / n, dx / n) + turn * 0.52, q = { x: p.position.x + Math.cos(a) * 3, y: p.position.y + Math.sin(a) * 3 },
        w = t.grid.nearestWalkable(q), s = g.camera.toScreen(R.geo.project(w.x, w.y), g.viewWidth, g.viewHeight);
      if (Math.hypot(w.x - q.x, w.y - q.y) < 0.5 && R.area.inPlay(t.world, w) && s.x > 30 && s.x < g.viewWidth - 30 && s.y > 160 && s.y < g.viewHeight - 160) drop = s;
    }
    return drop ? { id: list[0].id, x: list[0].s.x, y: list[0].s.y - 8 * zoom, tx: drop.x, ty: drop.y } : null;
  });
  let dragged = null;
  if (pick) {
    const to = { x: pick.tx, y: pick.ty };
    if (touch) {
      const cdp = await context.newCDPSession(page);
      const touchAt = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 1 }] });
      await touchAt('touchStart', pick);
      await frames(2);
      console.log(tag, 'pick', JSON.stringify(pick), 'dragging after touch start:', await page.evaluate(async () => (await import('/apps/web/src/native/unit-drag.ts')).dragging(goldfantasy.app.gameSession.game.town)));
      for (let i = 1; i <= 6; i++) { await touchAt('touchMove', { x: pick.x + (to.x - pick.x) * i / 6, y: pick.y + (to.y - pick.y) * i / 6 }); await frames(1); }
      console.log(tag, 'after moves:', JSON.stringify(await page.evaluate(async () => {
        const g = goldfantasy.app.gameSession.game, d = await import('/apps/web/src/native/unit-drag.ts'), c = await import('/apps/web/src/native/odin-controls.ts');
        return { dragging: d.dragging(g.town), moved: d.dragMoved(g.town), arcOpen: g.arcOpen };
      })));
      await shot('drag');
      await touchAt('touchEnd', to);
    } else {
      await page.mouse.move(pick.x, pick.y);
      await page.mouse.down();
      await frames(2);
      for (let i = 1; i <= 6; i++) { await page.mouse.move(pick.x + (to.x - pick.x) * i / 6, pick.y + (to.y - pick.y) * i / 6); await frames(1); }
      await shot('drag');
      await page.mouse.up();
    }
    await frames(4);
    dragged = await page.evaluate((id) => !!window.r.roles.placedAt(goldfantasy.app.gameSession.game.town, id), pick.id);
    console.log(tag, 'after end:', JSON.stringify(await page.evaluate(async (id) => {
      const g = goldfantasy.app.gameSession.game, d = await import('/apps/web/src/native/unit-drag.ts');
      return { dragging: d.dragging(g.town), note: d.dragNote(g), slot: window.r.roles.slotOf(g.town, id) ?? null, alive: g.town.person(id)?.health };
    }, pick.id)));
    console.log(tag, 'drop at', JSON.stringify(await page.evaluate(({ x, y }) => { const g = goldfantasy.app.gameSession.game, R = window.r, w = g.camera.toWorld({ x, y }, g.viewWidth, g.viewHeight), at = R.geo.unproject(w.x, w.y); return { at, inPlay: R.area.inPlay(g.town.world, at) }; }, to)));
    await shot('dropped');
  }
  console.log(tag, 'drag placed:', dragged, 'errors:', errors.slice(0, 5));
  await writeFile(resolve(out, `${tag}.json`), JSON.stringify({ log, dragged, errors: errors.slice(0, 10) }, null, 1));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
