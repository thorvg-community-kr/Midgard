/**
 * Captures the ending's row: a staged ending (`?epilogue=`) with formation strokes drawn for the fighters and workers
 * at work before the boss falls, then every tree child running to the shore and cheering there. Desktop and phone.
 *
 *   node studies/ending-row/capture.browser.mjs [--out=DIR]
 *
 * Headless Chromium on a Vite server of its own on a free port; both are closed at the end.
 */
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const root = resolve(import.meta.dirname, '../..');
const output = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? '/tmp/claude-1000/ending-row/shots';
await mkdir(output, { recursive: true });
const moments = [0.3, 3, 8, 9.0, 9.3, 9.6, 12];
const sizes = [['desktop', 1440, 900, 1, false], ['phone', 390, 844, 3, true]];
let server, browser;
try {
  server = await createServer({
    root, base: '/', logLevel: 'error', cacheDir: resolve(root, '.vite-endingrow'),
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [{
      name: 'ending-row-probe',
      configureServer(vite) {
        vite.middlewares.use('/ending-row-probe', (_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/apps/web/src/native/native.css"><canvas id="world"></canvas>');
        });
      },
    }],
  });
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  for (const [name, width, height, density, touch] of sizes) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: density, hasTouch: touch, isMobile: touch });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.stack ?? String(e)));
    await page.goto(`http://127.0.0.1:${port}/ending-row-probe?renderer=gl`);
    await page.evaluate(async () => {
      const { startNativeGame } = await import('/apps/web/src/native/bootstrap.ts');
      const runtime = await startNativeGame(document.querySelector('#world'), { titleScreen: true, epilogue: '2712,3410,9,40' }, 'gl', undefined, false);
      const { addStroke } = await import('/packages/engine/src/formation-paint.ts');
      const { odinOf } = await import('/packages/engine/src/odin-identity.ts');
      window.probe = { runtime, time: 0 };
      while (!runtime.app.gameSession?.game && window.probe.time < 30) runtime.app.render(runtime.host.width, runtime.host.height, (window.probe.time += 0.1));
      const town = runtime.app.gameSession.game.town, o = odinOf(town).position;
      // Strokes away from the shore, so a unit that answers its place would be seen pulled back.
      addStroke(town, 'warrior', [{ x: o.x - 6, y: o.y - 4 }, { x: o.x - 1, y: o.y - 7 }]);
      addStroke(town, 'archer', [{ x: o.x - 7, y: o.y - 2 }, { x: o.x - 2, y: o.y - 5 }]);
      addStroke(town, 'mage', [{ x: o.x - 8, y: o.y }, { x: o.x - 3, y: o.y - 3 }]);
      runtime.host.render(window.probe.time);
    });
    for (const t of moments) {
      await page.evaluate((t) => {
        const { runtime } = window.probe, game = runtime.app.gameSession?.game, start = () => game?.ending?.startedAt ?? -1;
        while (start() < 0 || window.probe.time - start() + 0.1 < t) {
          window.probe.time += 0.1;
          runtime.app.render(runtime.host.width, runtime.host.height, window.probe.time);
          if (window.probe.time > 200) break;
        }
        runtime.host.render((window.probe.time += 0.05));
      }, t);
      await page.screenshot({ path: `${output}/${name}-${t.toFixed(1).padStart(4, '0')}.png` });
    }
    if (errors.length) console.error(name, errors);
    await context.close();
  }
} finally {
  await browser?.close();
  await server?.close();
}
