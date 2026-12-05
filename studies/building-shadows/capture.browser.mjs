// Captures of the buildings' sun shadows (`castStanding` in `standing-shadows.ts`) in the real app, seed 5:
//   morning, noon, evening   day 4's settlement at the hour, beside its trees' shadows
//   snow                     day 6 with snow lying
//   night                    night by the campfire (the fires' local shadows)
//   phone                    a phone held upright at noon
//   node studies/building-shadows/capture.browser.mjs [--out DIR] [--only a,b] [--tag after]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const only = arg('only', 'hours,snow,night,phone').split(',');
const tag = arg('tag', 'after');
const out = resolve(arg('out', '/tmp/claude-1000/building-shadows'));
await mkdir(out, { recursive: true });
const root = resolve('.');
const server = await createServer({ root, configFile: resolve(root, 'vite.config.ts'), cacheDir: resolve(root, '.vite-bshadow'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } });
let browser;
const shots = [];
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
    await page.evaluate(async () => {
      goldfantasy.host.stop();
      window.clock = 100;
      window.perks = await import('/packages/engine/src/odin-perks.ts');
      window.odinOf = (await import('/packages/engine/src/odin-identity.ts')).odinOf;
    });
    return { context, page };
  };
  // Frames with the game standing (the hour held), Odin kept whole and offers taken.
  const frames = (page, n, zoom, paused = true, dt = 1 / 60) => page.evaluate(({ n, zoom, paused, dt }) => {
    const g = goldfantasy.app.gameSession.game;
    for (let i = 0; i < n; i++) {
      const t = g.town;
      if (!t.told.some((e) => e.startsWith('aesir-later:'))) t.told.push('aesir-later:99');
      while (perks.pendingPerks(t) && perks.perkOffer(t) && perks.takeOffered(t, 0));
      const o = odinOf(t); if (o) o.health = 1;
      g.paused = paused;
      if (zoom) { g.camera.zoom = zoom; if (g.zoomGoal !== undefined) g.zoomGoal = zoom; }
      goldfantasy.host.render((window.clock += dt));
    }
  }, { n, zoom, paused, dt });
  const dismiss = async (page) => {
    for (let k = 0; k < 3; ++k) {
      const b = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'perk-cards/later')?.bounds);
      if (!b) return;
      await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2);
      await frames(page, 30);
    }
  };
  const probe = (page) => page.evaluate(() => {
    const r = goldfantasy.app.gameSession.game.renderer, t = goldfantasy.app.gameSession.game.town;
    const rows = r.castShadows.rows;
    return { buildings: t.buildings().filter((b) => b.built()).map((b) => b.kind).join(','), standing: rows.reduce((n, row) => n + row.standing.length, 0), scenery: rows.reduce((n, row) => n + row.scenery.length, 0), alpha: r.castShadows.alpha, light: r.castShadows.light };
  });
  // On to the day's battle, where the sky is the day's.
  const battle = async (page) => {
    const phase = () => page.evaluate(async () => (await import('/packages/engine/src/raid-rounds.ts')).roundOutlook(goldfantasy.app.gameSession.game.town)?.phase);
    for (let k = 0; k < 600 && (await phase()) !== 'round'; ++k) await frames(page, 30, undefined, false, 1 / 15);
    await frames(page, 60 * 5, undefined, false);
  };
  const at = async (page, hour, name, label, zoom = 4) => {
    // The rounds pose the hour shown (`shownHour`): the town is held at this one instead.
    await page.evaluate((hour) => {
      const t = goldfantasy.app.gameSession.game.town;
      t.dayFraction = () => hour / 24;
      t.sky.previewTime(t.yearFraction(), hour / 24);
    }, hour);
    await frames(page, 90, zoom);
    await dismiss(page);
    console.log(name, JSON.stringify(await probe(page)));
    await page.screenshot({ path: resolve(out, `${name}.png`) });
    shots.push({ file: `${name}.png`, label });
  };
  if (only.includes('hours')) {
    const { context, page } = await open(4, { width: 1440, height: 900 });
    await frames(page, 60);
    await battle(page);
    await at(page, 8, `morning-${tag}`, 'Day 4, 8:00');
    await at(page, 12.5, `noon-${tag}`, 'Day 4, 12:30');
    await at(page, 17.5, `evening-${tag}`, 'Day 4, 17:30');
    await context.close();
  }
  if (only.includes('snow')) {
    const { context, page } = await open(6, { width: 1440, height: 900 });
    await frames(page, 60);
    await battle(page);
    await frames(page, 60 * 70, undefined, false);
    await at(page, 12.5, `snow-${tag}`, 'Day 6, noon, snow lying');
    await context.close();
  }
  if (only.includes('night')) {
    const { context, page } = await open(4, { width: 1440, height: 900 });
    await frames(page, 60);
    await at(page, 23, `night-${tag}`, 'Day 4, night by the campfire', 6);
    await context.close();
  }
  if (only.includes('phone')) {
    const { context, page } = await open(4, { width: 390, height: 844 });
    await frames(page, 60);
    await battle(page);
    await at(page, 12.5, `phone-${tag}`, 'Phone, noon', 2.5);
    await context.close();
  }
  await writeFile(resolve(out, `shots-${tag}.json`), JSON.stringify(shots, null, 2));
} finally {
  await browser?.close();
  await server.close();
}
