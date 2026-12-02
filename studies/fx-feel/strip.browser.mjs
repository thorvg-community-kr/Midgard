// The feel of a fight, in the real app: frame strips of a Combat Simulator preset at a close zoom, for judging hits and
// kills by eye. Frames are driven one engine tick each (60 a second) and a crop round the thick of the fight is kept
// every `--every` frames.
//   node studies/fx-feel/strip.browser.mjs [--preset horde-tenth] [--zoom 5] [--out DIR] [--frames 90] [--every 3]
//       [--settle 240] [--root DIR]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const root = resolve(arg('root', '.')),
  preset = arg('preset', 'horde-tenth'),
  zoom = Number(arg('zoom', 5)),
  frames = Number(arg('frames', 90)),
  every = Number(arg('every', 3)),
  settle = Number(arg('settle', 240)),
  out = resolve(arg('out', 'artifacts/refactor/fx-feel/strip')),
  W = 960,
  H = 600;
await mkdir(out, { recursive: true });
const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  cacheDir: resolve(root, 'node_modules/.vite-fxfeel'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=${preset}`);
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.clock = 100;
    window.step = (n) => {
      for (let i = 0; i < n; ++i) goldfantasy.host.render((window.clock += 1 / 60));
    };
  });
  await page.evaluate((n) => step(n), 30);
  // The simulator starts paused until asked; set it going at the usual speed.
  await page.evaluate(() => {
    const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game;
    g.paused = false;
    g.speed = 1;
  });
  await page.evaluate((n) => step(n), settle);
  const focus = async () =>
    page.evaluate((zoom) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game,
        t = g.town,
        live = t.monsters().filter((m) => m.health > 0);
      if (!live.length) return false;
      // The thick of the fight: the live monster with the most of Odin's people within two tiles.
      let best = live[0], most = -1;
      for (const m of live) {
        const n = t.people().filter((p) => Math.hypot(p.position.x - m.position.x, p.position.y - m.position.y) < 2.2).length;
        if (n > most) (most = n), (best = m);
      }
      const at = { x: (best.position.x - best.position.y) * 32, y: (best.position.x + best.position.y) * 16 };
      g.setView({ x: at.x, y: at.y - 8, zoom });
      return true;
    }, zoom);
  await focus();
  for (let k = 0; k < frames; ++k) {
    await page.evaluate(() => step(1));
    if (k % every === 0) await page.screenshot({ path: resolve(out, `f${String(k).padStart(3, '0')}.png`) });
  }
  console.log('wrote', out);
} finally {
  await browser?.close();
  await server.close();
}
