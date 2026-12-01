// Falling snow through a zoom of the wheel, frame by frame, in the real app (seed 5), for one or two trees of the
// source in turn: three steps in and three back out (two notches each; the game opens at its widest) while it snows, a frame a sixtieth of a second, kept every
// second frame (`snow-zoom-*`), and a strip of them side by side.
//   node studies/snow-zoom/zoom.browser.mjs [--roots .base,.] [--out artifacts/refactor/opus-perf4/snow-zoom]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const roots = arg('roots', '.').split(',').map((r) => resolve(r));
const sides = roots.length === 2 ? ['before', 'after'] : ['after'];
const out = resolve(arg('out', 'artifacts/refactor/opus-perf4/snow-zoom'));
await mkdir(out, { recursive: true });
const servers = await Promise.all(roots.map((r) => createServer({ root: r, configFile: resolve(r, 'vite.config.ts'), cacheDir: resolve(r, '.vite-perf'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } })));
let browser;
try {
  for (const s of servers) await listenLocal(s);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (let k = 0; k < roots.length; ++k) {
    const context = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
    await context.addInitScript(() => localStorage.setItem('midgard.guide', JSON.stringify({ focus: false, cards: false })));
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${servers[k].httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    const frames = (n, dt = 1 / 60) => page.evaluate(({ n, dt }) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += dt)); }, { n, dt });
    await frames(4, 0.16);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8, 0.16);
    await page.keyboard.press('Escape');
    await frames(40, 0.16);
    await page.evaluate(async () => {
      const { Weather } = await import('/packages/engine/src/climate.ts');
      const t = goldfantasy.app.gameSession.game.town;
      (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ stream: false });
      t.editHour(11);
      // Snow falls and keeps falling: the sky's own roll is held off.
      const sky = t.weather(), force = () => sky.force(Weather.Snow, 0.9);
      force();
      const advance = t.advance.bind(t);
      t.advance = (...a) => { const r = advance(...a); force(); return r; };
    });
    await frames(240);
    await page.mouse.move(480, 300);
    let n = 0;
    const shot = async () => page.screenshot({ path: resolve(out, `snow-zoom-${sides[k]}-${String(n++).padStart(2, '0')}.png`) });
    // Three notches out and three in, as the wheel sets them: the zoom eases to its goal by the frame's own time.
    for (const notch of [1, 1, 1, -1, -1, -1]) {
      await page.evaluate(async (notch) => {
        const g = goldfantasy.app.gameSession.game, { GameAppState } = await import('/apps/web/src/native/game-app-state.ts');
        const from = g.zoomGoal > 0 ? g.zoomGoal : g.camera.zoom;
        g.zoomGoal = Math.min(GameAppState.maxZoom, Math.max(GameAppState.minZoom * 0.5, from * GameAppState.zoomStep ** (notch * 2)));
      }, notch);
      for (let f = 0; f < 4; ++f) {
        await frames(2);
        await shot();
        if (process.env.DEBUG) console.log(await page.evaluate(() => { const g = goldfantasy.app.gameSession.game; return [g.camera.zoom, g.zoomGoal]; }));
      }
    }
    await context.close();
  }
} finally {
  await browser?.close();
  for (const s of servers) await s.close();
}
