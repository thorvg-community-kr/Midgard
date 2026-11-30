// A campaign jumped to day 29 played to Surtr's fall and through the ending, in the real app, for the gallery.
//   node studies/foe-families/won.browser.mjs [desk|phone] [--out dir]
// The day before 29 is kept as reached, Odin is given levels and the settlement sixty tree children of every kind (as
// `campaign.ts --from` does); the world then runs on its own (the stream of the rounds, the bosses, the band) at
// speed, Odin kept alive meanwhile, until Surtr has fallen; then the ending is drawn frame by frame and captured.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), device = args[0] ?? 'desk', touch = device === 'phone',
  outAt = args.indexOf('--out'), out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-steps/shots/won');
await mkdir(out, { recursive: true });
const viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ steps: true })));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const frames = (n, dt = 1 / 30) => page.evaluate(({ n, dt }) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const t = (window.shotClock += dt); if (i >= n - 2) host.render(t); else app.render(host.width, host.height, t); } }, { n, dt });
  await frames(4);
  for (let i = 0; i < 60; i++) {
    const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
    if (r) { if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2); else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; }
    await frames(10);
  }
  for (let i = 0; i < 120 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) { await page.keyboard.press('Escape'); await frames(10); }
  await frames(30);
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    const [sprouts, levels, odin, geo] = await Promise.all([
      import('/packages/engine/src/sprouts.ts'), import('/packages/engine/src/level-up.ts'),
      import('/packages/engine/src/odin-identity.ts'), import('/packages/engine/src/geometry.ts')]);
    const o = odin.odinOf(t);
    t.told.push('round:28');
    for (let i = 0; i < 90; ++i) levels.gainExperience(t, o, o.experienceToNextLevel());
    t.told = t.told.filter((e) => !e.startsWith('perk-offer'));
    const camp = t.world.camp(), kinds = ['warrior', 'archer', 'mage', 'breaker', 'worker'];
    for (let i = 0; i < 60; ++i) sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable(geo.point(camp.x + (i % 8) * 0.5 - 2, camp.y + Math.floor(i / 8) * 0.5 - 2)), kinds[i % 5]);
    window.odin = o;
  });
  // The world on its own at speed until Surtr has fallen; the cards of Odin's levels are taken as they come.
  const shotAt = async (name) => { await page.screenshot({ path: resolve(out, `${device}-${name}.png`) }); console.log(name); };
  let surtrShot = false;
  for (let k = 0; k < 600; ++k) {
    const state = await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game, t = g.town, { host, app } = goldfantasy;
      const boss = await import('/packages/engine/src/boss-raids.ts'), rounds = await import('/packages/engine/src/raid-rounds.ts');
      for (let i = 0; i < 40; ++i) {
        odin.health = Math.max(odin.health, 0.95);
        if (g.ending) break;
        t.advance(0.1);
        if (i % 8 === 0) app.render(host.width, host.height, (window.shotClock += 0.1));
      }
      host.render((window.shotClock += 0.1));
      // A level's cards stop the game: the first card is taken.
      const card = g.context.controls?.find?.((c) => c.enabled && /^perk-card|perk\//.test(c.id));
      if (card) card.activate?.();
      const b = t.beasts.find(boss.isBoss);
      return { day: rounds.roundOutlook(t)?.round ?? 0, phase: rounds.roundOutlook(t)?.phase, surtr: b && boss.bossNumber(b) === 5 ? Math.round(b.health) : -1, ending: !!g.ending, told: t.told.includes('saga-won') };
    });
    if (k % 10 === 0) console.log(JSON.stringify(state));
    if (state.surtr > 0 && !surtrShot) {
      await page.evaluate(async () => { const t = goldfantasy.app.gameSession.game.town, boss = await import('/packages/engine/src/boss-raids.ts'), b = t.beasts.find(boss.isBoss); odin.position = t.grid.nearestWalkable({ x: b.position.x - 3, y: b.position.y }); odin.path = []; });
      await frames(20);
      await shotAt('surtr');
      surtrShot = true;
    }
    if (state.ending) break;
  }
  // The ending, drawn on the frame clock: its moments, then the sheet.
  for (const [at, name] of [[1.5, 'ending-1'], [5, 'ending-5'], [9, 'ending-9'], [12, 'ending-words'], [17, 'ending-sheet']]) {
    await page.evaluate((at) => { const g = goldfantasy.app.gameSession.game, { host, app } = goldfantasy; while ((g.ending?.at ?? 0) < at) { app.render(host.width, host.height, (window.shotClock += 1 / 30)); if (!g.ending) break; } host.render((window.shotClock += 1 / 30)); }, at);
    await shotAt(name);
  }
  console.log(await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, seals = await import('/packages/engine/src/gate-seals.ts');
    const places = [...(g.ending?.places ?? new Map()).entries()], near = places.filter(([id, at]) => { const p = g.town.person(id); return p && Math.hypot(p.position.x - at.x, p.position.y - at.y) < 1; }).length;
    const o = places.find(([id]) => id === odin.id)?.[1];
    return JSON.stringify({ saga: seals.sagaState(g.town), held: g.ending?.held, round: g.endingRound, ended: goldfantasy.app.gameSession.command?.('session.ended'), atPlace: near + '/' + places.length, odinGap: o ? Math.hypot(odin.position.x - o.x, odin.position.y - o.y).toFixed(1) : null, camera: [g.camera.x, g.camera.y, g.camera.zoom].map((v) => +v.toFixed(2)) });
  }));
  if (errors.length) console.log(errors.slice(0, 5));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
