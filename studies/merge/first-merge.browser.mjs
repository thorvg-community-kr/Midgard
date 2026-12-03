// The first merge's moment in the real app (`first-life-moment.ts`): the day jump's dawn, run on until the first call,
// Odin set beside it, then frames as the three fold into one, the view goes to it and its card stands, and after.
//   node studies/merge/first-merge.browser.mjs [--out DIR] [--phone]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback),
  phone = args.includes('--phone'),
  tag = phone ? 'phone' : 'desk',
  out = resolve(opt('out', 'artifacts/refactor/first-merge'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: phone, isMobile: phone }),
    page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=4`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const frames = (n, step = 1 / 60) =>
    page.evaluate(({ n, step }) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const t = (window.shotClock += step);
        if (i >= n - 1) host.render(t);
        else app.render(host.width, host.height, t);
      }
    }, { n, step });
  const bounds = (id, menu) =>
    page.evaluate(({ id, menu }) => {
      const app = goldfantasy.app;
      const ctx = menu ? app.overlay : app.gameSession?.game?.context;
      return ctx?.controls.find((c) => c.enabled && c.id === id)?.bounds;
    }, { id, menu });
  const press = async (r) => (phone ? page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2) : page.mouse.click(r.x + r.w / 2, r.y + r.h / 2));
  await frames(4);
  for (let i = 0; i < 60 && !(await page.evaluate(() => goldfantasy.app.current === 'Game')); i++) {
    const r = await bounds('new-game', true);
    if (r) await press(r);
    await frames(10);
  }
  for (let i = 0; i < 160 && !(await page.evaluate(() => goldfantasy.app.intro === 'None')); i++) {
    await page.keyboard.press('Escape');
    await frames(10);
  }
  // No merge before the one captured, so it is the game's first.
  await page.evaluate(async () => {
    goldfantasy.app.gameSession.services.frameTime = () => window.shotClock;
    const x = await import('/packages/engine/src/experiments.ts');
    x.setExperiments({ ...x.currentExperiments(), merge: false });
  });
  // The opening cards come late: wait for them and take them.
  for (let i = 0; i < 300 && !(await bounds('perk-cards/card-0')); ++i) await frames(2, 0.05);
  for (let k = 0; k < 4; k++) {
    const card = await bounds('perk-cards/card-0');
    if (!card) break;
    await press(card);
    await frames(60);
  }
  if (!phone) await page.mouse.move(viewport.width - 40, 60);
  const called = await page.evaluate(async () => {
    window.mod = {
      calls: await import('/packages/engine/src/merge-calls.ts'),
      merge: await import('/packages/engine/src/sprout-merge.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      odin: await import('/packages/engine/src/odin-identity.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
      hints: await import('/apps/web/src/native/first-hints.ts'),
    };
    const g = goldfantasy.app.gameSession.game, t = g.town;
    t.told.push(...Object.values(mod.hints.hintTold));
    const x = await import('/packages/engine/src/experiments.ts');
    x.setExperiments({ ...x.currentExperiments(), merge: true });
    t.peace = true;
    for (const m of t.beasts) if (m.raider) m.health = 0;
    for (let i = 0; i < 60 * 40 && !mod.calls.mergeCalls(t).length; i++) {
      t.advance(1 / 60);
      g.dispatchWork();
      while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t) && mod.perks.takeOffered(t, 0));
    }
    const c = mod.calls.mergeCalls(t)[0];
    if (!c) return null;
    const o = mod.odin.odinOf(t);
    o.position = t.grid.nearestWalkable({ x: c.spot.x + 3, y: c.spot.y + 3 });
    o.path = [];
    const at = mod.geometry.project(o.position.x, o.position.y);
    [g.camera.x, g.camera.y] = [at.x, at.y - 24];
    return { kind: c.kind, told: t.told.includes('hint:first-merge') };
  });
  console.log(tag, 'called', JSON.stringify(called));
  if (!called) throw Error('no call');
  let n = 0, mergedAt = -1;
  const shots = [0.1, 0.5, 1.2, 2.2, 3.5, 5.5, 7.5];
  for (let i = 0; i < 60 * 30; i++) {
    await frames(6, 1 / 60);
    const merged = await page.evaluate(() => mod.merge.recentMerges(goldfantasy.app.gameSession.game.town).length > 0);
    if (merged && mergedAt < 0) mergedAt = await page.evaluate(() => window.shotClock);
    if (mergedAt < 0) continue;
    const since = (await page.evaluate(() => window.shotClock)) - mergedAt;
    if (n < shots.length && since >= shots[n]) {
      await page.screenshot({ path: resolve(out, `${tag}-${String(n).padStart(2, '0')}-${shots[n]}s.png`) });
      ++n;
    }
    if (n >= shots.length) break;
  }
  console.log(tag, 'shots', n, await page.evaluate(() => goldfantasy.app.gameSession.game.town.told.includes('hint:first-merge')));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
