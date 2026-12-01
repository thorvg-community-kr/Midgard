// The spacing of a placed selection (`placeGroup`): twenty and sixty placed, the old spacing against the new: the scripted player of `studies/play` with the placing player of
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
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-rounds2/spacing');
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
  const shot = async (name) => { await frames(8); await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) }); };
  for (const count of [20, 60]) {
    for (const [label, across, depth] of [['before', 0.75, 0.85], ['after', 0.5, 0.52]]) {
      await page.evaluate(async ({ count, across, depth }) => {
        const g = goldfantasy.app.gameSession.game, t = g.town;
        const sprouts = await import('/packages/engine/src/sprouts.ts'), geo = await import('/packages/engine/src/geometry.ts');
        const roles = await import('/packages/engine/src/night-roles.ts'), odin = (await import('/packages/engine/src/odin-player.ts')).odinOf(t);
        const area = (await import('/packages/engine/src/play-area.ts')).playArea(t.world), gate = area.entries[area.way].gate;
        roles.groupRules.across = across;
        roles.groupRules.depth = depth;
        let kids = t.folk.filter((p) => sprouts.isSprout(p) && p.health > 0);
        const kinds = ['warrior', 'warrior', 'breaker', 'archer', 'archer', 'mage', 'worker', 'worker'];
        for (let i = kids.length; i < count; ++i)
          sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable(geo.point(odin.position.x - 2 + (i % 8) * 0.6, odin.position.y + 2 + Math.floor(i / 8) * 0.6)), kinds[i % kinds.length]);
        kids = t.folk.filter((p) => sprouts.isSprout(p) && p.health > 0).slice(0, count);
        const at = t.grid.nearestWalkable(geo.point(odin.position.x + 3, odin.position.y - 1));
        roles.placeGroup(t, kids.map((p) => p.id), at, gate);
        for (let i = 0; i < 120; ++i) { t.advance(0.1); g.dispatchWork(); }
      }, { count, across, depth });
      await shot(`${count}-${label}`);
    }
  }
  console.log(tag, 'done', JSON.stringify(errors.slice(0, 5)));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
