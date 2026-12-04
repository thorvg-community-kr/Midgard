/**
 * Captures the ending in the real app, launched as `?epilogue=held,felled,round` would: moments across it and its
 * sheet, at desktop and phone sizes, in English and Korean, reduced motion, and a run of frames for a contact sheet.
 * With --frame it measures the frame during the ending with 160 tree children instead.
 *
 *   node studies/epilogue/capture.browser.mjs [--quick | --frame]
 *
 * Writes under artifacts/refactor/opus-epilogue/ending/. Headless Chromium on a Vite server of its own on a free port;
 * both are closed at the end.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const root = resolve(import.meta.dirname, '../..');
const output = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? resolve(root, 'artifacts/refactor/opus-epilogue/ending');
await mkdir(`${output}/shots`, { recursive: true });
const quick = process.argv.includes('--quick'),
  frame = process.argv.includes('--frame');
const moments = quick ? [3, 6, 9.3, 9.6, 11.2, 12.8, 15.2, 15.8, 18] : [0.4, 1.2, 2.4, 4, 5.5, 7, 8.5, 10, 11.8, 13.5, 15.2, 18];
const sizes = quick
  ? [['desktop', 1440, 900, 1, false], ['phone', 390, 844, 3, true]]
  : [
      ['desktop', 1440, 900, 1, false],
      ['phone', 390, 844, 3, true],
      ['phone-land', 844, 390, 2, true],
    ];
let server, browser;
try {
  server = await createServer({
    root,
    base: '/',
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [
      {
        name: 'epilogue-probe',
        configureServer(vite) {
          vite.middlewares.use('/epilogue-probe', (_req, res) => {
            res.setHeader('Content-Type', 'text/html');
            res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/apps/web/src/native/native.css"><canvas id="world"></canvas>');
          });
        },
      },
    ],
  });
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  const open = async (viewport, density, touch, still, locale, tally) => {
    const context = await browser.newContext({ viewport, deviceScaleFactor: density, hasTouch: touch, isMobile: touch, reducedMotion: still ? 'reduce' : 'no-preference' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.stack ?? String(e)));
    await page.goto(`http://127.0.0.1:${port}/epilogue-probe`);
    await page.evaluate(async ([locale, tally]) => {
      // The game's own rules: the experiments (merging fours among them) are off.
      localStorage.setItem('midgard.experiments', JSON.stringify({ merge: false, randomBirth: false, mashing: false }));
      const { storeLocale } = await import('/packages/localization/src/index.ts');
      storeLocale(locale);
      const { startNativeGame } = await import('/apps/web/src/native/bootstrap.ts');
      const runtime = await startNativeGame(document.querySelector('#world'), { titleScreen: true, epilogue: tally }, 'gl', undefined, false);
      window.probe = { runtime, time: 0 };
      runtime.host.render(0);
    }, [locale, tally]);
    return { context, page, errors };
  };
  // Advances the frame clock to `t` seconds after the ending began, at a tenth of a second a frame.
  const goTo = (page, t) =>
    page.evaluate((t) => {
      const { runtime } = window.probe,
        game = runtime.app.gameSession?.game;
      const start = () => (game?.ending?.startedAt ?? -1);
      while (start() < 0 || window.probe.time - start() + 0.1 < t) {
        window.probe.time += 0.1;
        runtime.app.render(runtime.host.width, runtime.host.height, window.probe.time);
        if (window.probe.time > 200) break;
      }
      runtime.host.render((window.probe.time += 0.05));
    }, t);
  if (frame) {
    const { context, page, errors } = await open({ width: 1440, height: 900 }, 1, false, false, 'EN', '2712,3410,10,160');
    await goTo(page, 0.1);
    const times = await page.evaluate(() => {
      const { runtime } = window.probe, out = [];
      // Every frame of the ending at 30 a second: the sheet stands at 14.6 s and is in view by 16.
      for (let i = 0; i < 520; i++) {
        const t0 = performance.now();
        runtime.host.render((window.probe.time += 1 / 30));
        out.push(performance.now() - t0);
      }
      return out;
    });
    const sorted = [...times].sort((a, b) => a - b), q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
    const report = { frames: times.length, median: q(0.5), p90: q(0.9), p99: q(0.99), worst: sorted.at(-1), children: await page.evaluate(() => window.probe.runtime.app.gameSession.game.town.folk.length - 1), errors };
    await writeFile(`${output}/frame.json`, JSON.stringify({ ...report, times }, null, 1));
    console.log(JSON.stringify(report));
    await context.close();
  } else {
    for (const [name, width, height, density, touch] of sizes)
      for (const locale of quick ? ['EN'] : ['EN', 'KR'])
        for (const still of quick ? [false] : [false, true]) {
          if (still && (locale === 'KR' || name !== 'desktop')) continue;
          const { context, page, errors } = await open({ width, height }, density, touch, still, locale, '2712,3410,9');
          for (const t of still ? [0.4, 3, 18] : moments) {
            await goTo(page, t);
            await page.screenshot({ path: `${output}/shots/${name}-${locale}${still ? '-still' : ''}-${t.toFixed(1).padStart(4, '0')}.png` });
          }
          if (errors.length) console.error(name, locale, errors);
          await context.close();
        }
    if (!quick) {
      const { context, page } = await open({ width: 720, height: 450 }, 1, false, false, 'EN', '2712,3410,9');
      await mkdir(`${output}/run`, { recursive: true });
      for (let n = 0, t = 0; t <= 18.2; n++, t += 0.3) {
        await goTo(page, t);
        await page.screenshot({ path: `${output}/run/${String(n).padStart(3, '0')}.png` });
      }
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await server?.close();
}
