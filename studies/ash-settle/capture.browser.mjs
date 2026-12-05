// Captures of Muspell's ash (`ash-lies.ts`, `fallAsh` in `step-sky.ts`) in the real app, on the brow map (seed 5):
//   day7-*   from day 7's dawn: the frost's snow melting away over the battle, a light ash beginning to fall late
//   day8-*   from day 8's dawn: the ash falling and settling over the first minute
//   day9-*   settled from the start: a battle at the desktop's widest zoom, a close-up with prints, night by the fire
//   end-*    the ending's land coming to life clears it
//   phone-*  a phone held upright at its widest view, settled
//   node studies/ash-settle/capture.browser.mjs [--out /tmp/claude-1000/ash-settle]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const only = arg('only', 'day7,day8,day9,phone').split(',');
const out = resolve(arg('out', '/tmp/claude-1000/ash-settle'));
await mkdir(out, { recursive: true });
const root = resolve('.');
const server = await createServer({ root, configFile: resolve(root, 'vite.config.ts'), cacheDir: resolve(root, '.vite-ash'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } });
let browser;
const shots = [], costs = {};
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const open = async (day, viewport) => {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, ...(viewport.width < 500 ? { hasTouch: true, isMobile: true } : {}) });
    await context.addInitScript(() => {
      localStorage.setItem('midgard.guide', JSON.stringify({ focus: false, cards: false }));
      localStorage.setItem('midgard.debug', 'true');
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5&day=${day}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy?.app?.gameSession?.game || document.querySelector('#startup-error'), undefined, { timeout: 240000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; window.worst = 0; });
    await page.evaluate(async () => {
      window.perks = await import('/packages/engine/src/odin-perks.ts');
      window.odinOf = (await import('/packages/engine/src/odin-identity.ts')).odinOf;
      goldfantasy.app.gameSession.game.paused = false;
    });
    return { context, page };
  };
  // Frames at the game's own pace; `look` keeps the slowest frame's time spent in the look's sweep.
  const frames = (page, n, dt = 1 / 60, zoom) => page.evaluate(({ n, dt, zoom }) => {
    const g = goldfantasy.app.gameSession.game;
    for (let i = 0; i < n; i++) {
      const t = g.town;
      // No offer waits on a press: the Æsir are put by, Odin takes his first card, and he is kept standing.
      if (!t.told.some((e) => e.startsWith('aesir-later:'))) t.told.push('aesir-later:99');
      while (perks.pendingPerks(t) && perks.perkOffer(t) && perks.takeOffered(t, 0));
      const o = odinOf(t); if (o) o.health = 1;
      g.paused = false;
      if (zoom) { g.camera.zoom = zoom; if (g.zoomGoal !== undefined) g.zoomGoal = zoom; }
      const t0 = performance.now();
      goldfantasy.host.render((window.clock += dt));
      window.worst = Math.max(window.worst, performance.now() - t0);
    }
  }, { n, dt, zoom });
  // The Æsir's offer at a day start waits on a press: put it by.
  const dismiss = async (page) => {
    for (let k = 0; k < 3; ++k) {
      const b = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'perk-cards/later')?.bounds);
      if (!b) return;
      await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2);
      await frames(page, 30);
    }
  };
  const shot = async (page, name, label) => {
    await dismiss(page);
    await page.screenshot({ path: resolve(out, `${name}.png`) });
    shots.push({ file: `${name}.png`, label });
  };
  const state = (page) => page.evaluate(async () => {
    const t = goldfantasy.app.gameSession.game.town, a = await import('/packages/native-renderer/src/ash-lies.ts'),
      r = await import('/packages/engine/src/raid-rounds.ts');
    const cs = await import('/packages/engine/src/campaign-steps.ts'), ex = await import('/packages/engine/src/experiments.ts');
    return { weather: t.climate().weather, intensity: t.climate().intensity, cover: (await import('/packages/native-renderer/src/ash-lies.ts')).coverClimate(t).snow, time: t.time, paused: goldfantasy.app.gameSession.game.paused, step: cs.shownStep(t), steps: ex.experiments?.().steps, told: t.told.filter((x) => x.startsWith('round')), ...a.pictured(t), engineSnow: t.climate().snow, outlook: r.roundOutlook(t), worst: window.worst };
  });
  const lapse = async (day, steps, every) => {
    const { context, page } = await open(day, { width: 1440, height: 900 });
    await frames(page, 30);
    // The day start stands in the night before it: on to its last seconds, then the dawn.
    for (let k = 0; k < 400 && (await state(page)).outlook?.phase === 'night' && (await state(page)).outlook.wait > 6; ++k) await frames(page, 30, 1 / 15);
    for (let k = 0; k <= steps; ++k) {
      const st = await state(page);
      console.log(`day${day} ${k}`, JSON.stringify({ time: st.time, paused: st.paused, step: st.step, steps: st.steps, told: st.told, snow: st.snow, ash: st.ash, fall: st.fall, engine: st.engineSnow.toFixed(2), phase: st.outlook?.phase, since: st.outlook?.since?.toFixed(0) }));
      await shot(page, `day${day}-${String(k).padStart(2, '0')}`, `Day ${day}, ${st.outlook?.phase} ${Math.round(st.outlook?.since ?? 0)} s: snow ${st.snow}, ash ${st.ash}`);
      await page.evaluate(() => { window.worst = 0; });
      await frames(page, every * 60);
      costs[`day${day}-${k}`] = (await state(page)).worst;
    }
    return { context, page };
  };
  // A battle frame and a night frame of every day, and day 3's storm with a lightning flash.
  if (only.includes('days'))
    for (let day = 1; day <= 9; ++day) {
      const { context, page } = await open(day, { width: 1440, height: 900 });
      await frames(page, 30);
      const phase = async () => (await state(page)).outlook?.phase;
      for (let k = 0; k < 600 && (await phase()) !== 'round'; ++k) await frames(page, 30, 1 / 15);
      for (let k = 0; k < 10; ++k) await frames(page, 60, 1 / 15);
      let st = await state(page);
      console.log(`day${day} battle`, JSON.stringify({ w: st.weather, i: st.intensity, cover: st.cover, ash: st.ash, phase: st.outlook?.phase }));
      await shot(page, `days-${day}-battle`, `Day ${day} battle: weather ${st.weather}, cover ${st.cover}`);
      if (day === 3)
        for (let k = 0, n = 0; k < 400 && n < 6; ++k) {
          await frames(page, 2);
          if (await page.evaluate(() => !!goldfantasy.app.gameSession.game.renderer.strike)) await shot(page, `storm-${n++}`, 'Day 3 storm: a flash');
        }
      for (let k = 0; k < 2000 && !['night', 'rest'].includes(await phase()); ++k) await frames(page, 15, 1 / 30);
      await frames(page, 600);
      st = await state(page);
      console.log(`day${day} night`, JSON.stringify({ w: st.weather, i: st.intensity, cover: st.cover, ash: st.ash, phase: st.outlook?.phase }));
      await shot(page, `days-${day}-night`, `Day ${day} night: weather ${st.weather}, cover ${st.cover}`);
      await context.close();
    }
  if (only.includes('day7')) await (await lapse(7, 8, 20)).context.close();
  if (only.includes('day8')) await (await lapse(8, 6, 15)).context.close();
  if (only.includes('day9')) {
    const { context, page } = await open(9, { width: 1440, height: 900 });
    await frames(page, 60);
    await frames(page, 40 * 60, 1 / 60, 2.46);
    await shot(page, 'day9-battle', 'Day 9 battle at the widest desktop zoom');
    await frames(page, 30, 1 / 60, 9);
    await shot(page, 'day9-close', 'Close-up: prints in the ash');
    await page.evaluate(async () => {
      const t = goldfantasy.app.gameSession.game.town;
      t.editHour?.(23);
    });
    await frames(page, 120, 1 / 60, 4);
    await shot(page, 'day9-night', 'Night by the fire');
    // The ending's land coming to life, staged on the renderer's own tones.
    for (const [k, land] of [[0, 0.3], [1, 0.6], [2, 1]]) {
      await page.evaluate((land) => { const r = goldfantasy.app.gameSession.game.renderer; r.ending = { ...r.ending, land, sea: land }; }, land);
      await frames(page, 60, 1 / 60, 2.46);
      await shot(page, `end-${k}`, `The ending: land ${land}`);
    }
    await context.close();
  }
  if (only.includes('phone')) {
    const { context, page } = await open(9, { width: 390, height: 844 });
    await frames(page, 30 * 60);
    await shot(page, 'phone-settled', 'Phone, settled');
    await context.close();
  }
  await writeFile(resolve(out, 'shots.json'), JSON.stringify({ shots, costs }, null, 2));
  console.log('worst frames (ms)', JSON.stringify(costs));
} finally {
  await browser?.close();
  await server.close();
}
