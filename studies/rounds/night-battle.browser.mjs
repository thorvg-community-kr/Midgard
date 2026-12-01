// A night battle: a small placed line against a horde made thick for the picture, held on past dusk into the dark: the scripted player of `studies/play` with the placing player of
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
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-rounds2/night-battle');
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
  // The view is set over the fight (between Odin and the middle of what is left), then the picture is taken.
  const shot = async (name) => {
    await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game, t = g.town, geo = await import('/packages/engine/src/geometry.ts');
      const left = t.beasts.filter((m) => m.raider && m.health > 0);
      if (!left.length) return;
      const odin = window.N.odin, x = left.reduce((a, m) => a + m.position.x, 0) / left.length, y = left.reduce((a, m) => a + m.position.y, 0) / left.length;
      const at = geo.project(x, y);
      console.log('left at', x.toFixed(1), y.toFixed(1), 'odin', odin.position.x.toFixed(1), odin.position.y.toFixed(1));
      g.camera.x = at.x;
      g.camera.y = at.y;
    });
    await frames(3);
    await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) });
  };
  const state = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    const sprouts = await import('/packages/engine/src/sprouts.ts'), geo = await import('/packages/engine/src/geometry.ts');
    const roles = await import('/packages/engine/src/night-roles.ts'), odin = (await import('/packages/engine/src/odin-player.ts')).odinOf(t);
    const rounds = await import('/packages/engine/src/raid-rounds.ts');
    const area = (await import('/packages/engine/src/play-area.ts')).playArea(t.world), gate = area.entries[area.way].gate;
    window.N = { rounds, odin };
    // A horde far thicker than a first day's, so a small line is still fighting when the night comes.
    (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ size: 14 });
    const kinds = ['warrior', 'warrior', 'archer', 'archer', 'breaker', 'mage', 'warrior', 'archer'];
    const kids = kinds.map((kind, i) => sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable(geo.point(odin.position.x + 1 + (i % 4) * 0.5, odin.position.y + 1 + Math.floor(i / 4) * 0.5)), kind));
    for (let i = 0; i < 80; ++i) { t.advance(0.1); g.dispatchWork(); }
    const at = t.grid.nearestWalkable(geo.point(odin.position.x + 2, odin.position.y));
    roles.placeGroup(t, kids.map((p) => p.id), at, gate);
    rounds.beginDay(t);
    // The day's hundred seconds, then four into the night.
    for (let i = 0; i < 1040; ++i) { t.advance(0.1); g.dispatchWork(); }
    // The level cards the day brought are taken, so the picture shows the field.
    const perks = await import('/packages/engine/src/odin-perks.ts');
    for (let i = 0; i < 200 && perks.pendingPerks(t); ++i) perks.takeOffered(t, 0);
    const o = rounds.roundOutlook(t);
    return { phase: o.phase, left: o.left, round: o.round, groups: t.raidCount, felled: t.chronicle.monstersSlain, begun: rounds.roundOutlook(t).since };
  });
  console.log(tag, 'after dusk', JSON.stringify(state));
  await frames(30);
  await shot('night-battle');
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, perks = await import('/packages/engine/src/odin-perks.ts');
    for (let i = 0; i < 25; ++i) { g.town.advance(0.1); g.dispatchWork(); }
    for (let i = 0; i < 200 && perks.pendingPerks(g.town); ++i) perks.takeOffered(g.town, 0);
  });
  const later = await page.evaluate(() => { const o = window.N.rounds.roundOutlook(goldfantasy.app.gameSession.game.town); return { phase: o.phase, left: o.left }; });
  console.log(tag, 'two and a half seconds on', JSON.stringify(later));
  await frames(20);
  await shot('night-battle-2');
  console.log(tag, 'done', JSON.stringify(errors.slice(0, 5)));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
