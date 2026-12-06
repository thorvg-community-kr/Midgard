// What a unit did, seen in the real app (`unit-deeds.ts`, `unit-deeds-look.ts`, the "Day N held" strip's account):
// a day played by ticks from the debug day jump, its "Day held" strip with the account, the next day's strip with the
// comparison, a close-up of veterans' marks with the hover name, and an upgrade's wave through the band.
//   node studies/unit-deeds/capture.browser.mjs [--phone] [--day 3] [--out DIR]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback),
  phone = args.includes('--phone'),
  day = Number(opt('day', 3)),
  tag = phone ? 'phone' : 'desk',
  out = resolve(opt('out', '/tmp/claude-1000/unit-deeds'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-deeds'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: phone, deviceScaleFactor: 1 }),
    page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=${day}`, { waitUntil: 'domcontentloaded' });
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
  const click = async (id) => {
    const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
    if (!r) return false;
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    return true;
  };
  const shot = (name) => page.screenshot({ path: resolve(out, `${tag}-${name}.png`) });
  await frames(4);
  for (let i = 0; i < 60 && !(await click('new-game')); i++) await frames(10);
  for (let i = 0; i < 160 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) {
    await page.keyboard.press('Escape');
    await frames(10);
  }
  await frames(30);
  if (!phone) await page.mouse.move(viewport.width - 40, 60);
  await page.evaluate(async () => {
    window.mod = {
      perks: await import('/packages/engine/src/odin-perks.ts'),
      odin: await import('/packages/engine/src/odin-identity.ts'),
      rounds: await import('/packages/engine/src/raid-rounds.ts'),
      deeds: await import('/packages/engine/src/unit-deeds.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
    };
    window.settle = () => {
      const t = goldfantasy.app.gameSession.game.town, o = mod.odin.odinOf(t);
      o.health = 1;
      // Kept standing, so the band lives through the days the capture plays.
      for (const p of t.folk) if (p.health > 0 && p.health < 0.6) p.health = 0.6;
      while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t) && mod.perks.takeOffered(t, 0));
    };
    window.run = (until, most) => {
      const g = goldfantasy.app.gameSession.game, t = g.town;
      for (let i = 0; i < 60 * most && !until(t); i++) {
        t.advance(1 / 60);
        g.dispatchWork();
        settle();
      }
      return until(t);
    };
  });
  // Two days: each to its battle (its dawn drawn), then to the night; the strip is shot as it stands.
  for (const d of [0, 1]) {
    await page.evaluate(() => run((t) => mod.rounds.roundOutlook(t)?.phase === 'round', 400));
    await frames(3);
    const ok = await page.evaluate((after) => run((t) => mod.rounds.roundOutlook(t)?.phase === 'night' && mod.rounds.roundOutlook(t).round > after, 1500), d === 0 ? 0 : await page.evaluate(() => window.firstRound));
    if (d === 0) await page.evaluate(() => { window.firstRound = mod.rounds.roundOutlook(goldfantasy.app.gameSession.game.town).round; });
    if (!ok) throw Error('no night came ' + JSON.stringify(await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; return { o: mod.rounds.roundOutlook(t), told: t.told.filter((e) => e.startsWith('saga')), alive: t.folk.filter((p) => p.health > 0).length, raiders: t.beasts.filter((m) => m.raider && m.health > 0).length }; })));
    await frames(10);
    for (const at of [0.5, 2.0]) {
      await frames(Math.round(at * 60) - (at === 0.5 ? 10 : 30));
      await shot(`held${d}-${at}`);
    }
    console.log('day', d, JSON.stringify(await page.evaluate(() => { const a = mod.deeds.dayAccount(goldfantasy.app.gameSession.game.town); return { ...a, kinds: [...a.kinds] }; })));
  }
  await frames(480);
  // Veterans close up: the band in a row beside Odin, the world held still, and the pointer on the one that felled most.
  const vet = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t),
      felled = (p) => mod.deeds.deedsOf(t, p.id)?.all.felled ?? 0,
      row = t.folk.filter((p) => p.health > 0 && p !== o).sort((a, b) => felled(b) - felled(a)).slice(0, 6);
    if (!row.length) return null;
    row.forEach((p, i) => { p.inside = false; p.path = []; p.position = t.grid.nearestWalkable({ x: o.position.x + 1 + i * 0.55, y: o.position.y - 1 - i * 0.55 }); });
    g.camera.zoom = g.zoomGoal = 6;
    g.paused = true;
    window.vet = row[0];
    return row.map((p) => felled(p));
  });
  console.log('veterans', vet);
  if (vet) {
    await frames(40);
    await shot('marks');
    if (!phone) {
      const s = await page.evaluate(() => {
        const g = goldfantasy.app.gameSession.game, p = vet.position;
        return g.camera.toScreen(mod.geometry.project(p.x, p.y), g.viewWidth, g.viewHeight);
      });
      await page.mouse.move(s.x, s.y - 25);
      await frames(20);
      await shot('hover');
      await page.mouse.move(viewport.width - 40, 60);
    }
    await page.evaluate(() => { goldfantasy.app.gameSession.game.paused = false; });
    // An upgrade: every unit's Attack bought at the training ground; frames through the wave.
    await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; t.told.push('train:units:blow'); mod.perks.refreshPerks?.(t); goldfantasy.app.gameSession.game.camera.zoom = goldfantasy.app.gameSession.game.zoomGoal = 3.5; });
    for (let i = 0; i < 10; i++) {
      await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; for (let k = 0; k < 5; k++) g.town.advance(1 / 60); });
      await frames(5);
      await shot(`wave-${String(i).padStart(2, '0')}`);
    }
  }
  if (errors.length) console.log('errors', errors.slice(0, 5));
} finally {
  await browser?.close();
  await server.close();
}
