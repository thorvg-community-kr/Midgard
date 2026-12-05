// The day's light running into evening (`evening-light.ts`) and a boss coming into view (`boss-arrival-moment.ts`),
// shot in the real app.
//   node studies/dusk-boss/capture.browser.mjs --mode day|boss|arrival [--day 4] [--phone] [--seed 5] [--out DIR]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  mode = opt('mode', 'day'),
  seed = Number(opt('seed', 5)),
  phone = args.includes('--phone'),
  day = Number(opt('day', mode === 'day' ? 4 : 5)),
  tag = `${mode}${phone ? '-phone' : ''}-d${day}`,
  out = resolve(opt('out', '/tmp/claude-1000/dusk-boss'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-duskboss'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: phone, deviceScaleFactor: 1 }),
    page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}&day=${day}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const frames = (n) =>
    page.evaluate((n) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const t = (window.shotClock += 1 / 60);
        if (i >= n - 1) host.render(t);
        else app.render(host.width, host.height, t);
      }
    }, n);
  const click = async (id) => {
    const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
    if (!r) return false;
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    return true;
  };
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
      boss: await import('/packages/engine/src/boss-raids.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      odin: await import('/packages/engine/src/odin-identity.ts'),
      rounds: await import('/packages/engine/src/raid-rounds.ts'),
      evening: await import('/packages/native-renderer/src/evening-light.ts'),
      arrival: await import('/apps/web/src/native/boss-arrival-moment.ts'),
    };
    window.settle = () => {
      const t = goldfantasy.app.gameSession.game.town, o = mod.odin.odinOf(t);
      o.health = 1;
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
    window.progress = (t) => { const o = mod.rounds.roundOutlook(t); return o?.phase === 'round' ? o.since / Math.max(1e-6, o.since + o.wait) : -1; };
    window.clearField = () => {
      const t = goldfantasy.app.gameSession.game.town, o = mod.odin.odinOf(t);
      for (const m of t.beasts) if (m.raider && m.health > 0) t.hurtCreature(m, m.health + 1, o);
    };
  });
  const shoot = async (name) => {
    await frames(20);
    await page.evaluate(() => settle());
    const s = await page.evaluate(() => {
      const t = goldfantasy.app.gameSession.game.town, o = mod.rounds.roundOutlook(t);
      return { phase: o?.phase, round: o?.round, progress: +progress(t).toFixed(2), night: +t.climate().night.toFixed(2), lit: +mod.evening.litClimate(t).night.toFixed(2), boss: !!mod.boss.bossAfield(t) };
    });
    const path = resolve(out, `${tag}-${name}.png`);
    await page.screenshot({ path });
    console.log(path, JSON.stringify(s));
  };
  if (mode === 'day' || mode === 'boss') {
    await page.evaluate(() => run((t) => mod.rounds.roundOutlook(t)?.phase === 'round', 400));
    for (const f of mode === 'boss' ? [0.05, 0.45, 0.6, 0.8, 0.99] : [0.05, 0.6, 0.8, 0.99]) {
      await page.evaluate((f) => run((t) => progress(t) >= f, 400), f);
      await shoot(`p${Math.round(f * 100)}`);
    }
    // On past the day's end: the fight going on (dusk, or a boss alive).
    await page.evaluate(() => run((t) => progress(t) < 0 || mod.rounds.roundOutlook(t)?.phase !== 'round', 60));
    await page.evaluate(() => run(() => false, 4));
    await shoot('fight-on');
    if (mode === 'boss') {
      await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town, b = mod.boss.bossAfield(t); if (b) t.hurtCreature(b, b.health + 1, mod.odin.odinOf(t)); });
      await frames(90);
      await shoot('boss-fallen');
    }
    await page.evaluate(() => clearField());
    await page.evaluate(() => run((t) => mod.rounds.roundOutlook(t)?.phase === 'night', 60));
    // Drawn on by frames so the eased light is seen settling.
    await shoot('held-0.3s');
    await frames(40);
    await shoot('held-1.3s');
    await frames(120);
    await shoot('held-3.6s');
  } else {
    // The boss walks in on its own from where it sets out; a frame every half second until its moment begins.
    await page.evaluate(() => run((t) => !!mod.boss.bossAfield(t), 600));
    let began = false;
    for (let i = 0; i < 240 && !began; i++) {
      await page.evaluate(() => run(() => false, 0.5));
      await frames(1);
      began = await page.evaluate(() => mod.arrival.bossArrivalPace(goldfantasy.app.gameSession.game) < 1 || mod.arrival.bossArrivalLean(goldfantasy.app.gameSession.game).x !== 0);
      if (i % 12 === 6) await shoot(`walk-${i}`);
    }
    console.log('began', began);
    for (const k of [10, 25, 40, 60]) {
      await frames(k === 10 ? 10 : 15);
      await page.screenshot({ path: resolve(out, `${tag}-moment-${k}.png`) });
      console.log(resolve(out, `${tag}-moment-${k}.png`));
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
