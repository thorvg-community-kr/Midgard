// Measures the title as a player sees it: the real frame loop (requestAnimationFrame), for a stretch of seconds
// across the weather spells, at several window sizes and pixel ratios. Run from the repository root:
//   node studies/title-still/lag.mjs OUT.json [seconds]
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = process.argv[2] ?? 'artifacts/refactor/opus-title/lag.json',
  seconds = Number(process.argv[3] ?? 40);
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const results = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const sizes = process.env.SIZES ? JSON.parse(process.env.SIZES) : [[1920, 1080, 1], [1920, 1080, 2], [1200, 760, 1]];
  for (const [width, height, dpr] of sizes) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      window.longTasks = [];
      new PerformanceObserver((list) => window.longTasks.push(...list.getEntries().map((e) => ({ at: e.startTime, ms: e.duration })))).observe({ entryTypes: ['longtask'] });
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000, polling: 50 });
    // WHOLE=1: the title built over the whole map, as before it built only its region (for a fair before/after).
    if (process.env.WHOLE)
      await page.evaluate(() => {
        const app = goldfantasy.app;
        Object.getPrototypeOf(app.preview).buildOnly = function () {};
        app.preparePreview();
        app.stage();
      });
    const startup = await page.evaluate(() => {
      const host = goldfantasy.host, app = goldfantasy.app;
      window.frames = [];
      const render = app.render.bind(app), present = host.present.bind(host), draw = host.render.bind(host);
      let js = 0, tvg = 0;
      app.render = (...a) => { const t = performance.now(); try { return render(...a); } finally { js = performance.now() - t; } };
      host.present = (...a) => { const t = performance.now(); try { return present(...a); } finally { tvg = performance.now() - t; } };
      host.render = (...a) => {
        const t = performance.now();
        draw(...a);
        const c = app.preview?.state().climate();
        window.frames.push({ at: t, js, tvg, title: app.titlePlay?.elapsed ?? 0, weather: c?.weather, rain: c?.intensity, wind: c?.wind });
        js = tvg = 0;
      };
      return { readyAt: performance.now(), current: app.current };
    });
    // The real loop, as it runs.
    await page.waitForTimeout(seconds * 1000);
    const report = await page.evaluate(async () => {
      const f = window.frames.slice(1),
        gaps = f.slice(1).map((x, i) => ({ ms: x.at - f[i].at, at: x.at, title: x.title, weather: x.weather, rain: x.rain, wind: x.wind, js: x.js, tvg: x.tvg }));
      const sorted = gaps.map((g) => g.ms).sort((a, b) => a - b),
        q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))],
        mean = (k) => f.reduce((s, x) => s + x[k], 0) / f.length,
        slow = (limit) => gaps.filter((g) => g.ms > limit).map((g) => ({ ms: +g.ms.toFixed(1), title: +g.title.toFixed(1), weather: g.weather, rain: +(g.rain ?? 0).toFixed(2), js: +g.js.toFixed(1), tvg: +g.tvg.toFixed(1) }));
      const jsSorted = f.map((x) => x.js).sort((a, b) => a - b), tvgSorted = f.map((x) => x.tvg).sort((a, b) => a - b);
      const memory = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : -1;
      return {
        frames: f.length,
        interval: { median: q(0.5), p95: q(0.95), p99: q(0.99), longest: sorted.at(-1) },
        over33: gaps.filter((g) => g.ms > 33).length,
        over50: gaps.filter((g) => g.ms > 50).length,
        slowFrames: slow(33).slice(0, 30),
        js: { mean: mean('js'), median: jsSorted[jsSorted.length >> 1], p99: jsSorted[Math.floor(jsSorted.length * 0.99)] },
        tvg: { mean: mean('tvg'), median: tvgSorted[tvgSorted.length >> 1], p99: tvgSorted[Math.floor(tvgSorted.length * 0.99)] },
        heapMB: memory,
        longTasksAtStart: window.longTasks.filter((t) => t.at < (window.frames[0]?.at ?? 0)).map((t) => +t.ms.toFixed(0)),
      };
    });
    // The cost of building the title again (as on a return to it): the world, the app and its first frame.
    const rebuild = await page.evaluate(() => {
      const app = goldfantasy.app, host = goldfantasy.host;
      host.stop();
      const t0 = performance.now();
      app.preparePreview();
      app.stage();
      const t1 = performance.now();
      host.render(performance.now() / 1000);
      const t2 = performance.now();
      host.render(performance.now() / 1000 + 1 / 60);
      const t3 = performance.now();
      return { prepare: t1 - t0, firstFrame: t2 - t1, secondFrame: t3 - t2 };
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    results.push({
      width, height, dpr, startup: { readyMs: startup.readyAt }, ...report, rebuild,
      heapTotalMB: metrics.JSHeapTotalSize / 1048576, nodes: metrics.Nodes, errors,
    });
    console.log(JSON.stringify(results.at(-1)));
    await context.close();
  }
  await writeFile(out, JSON.stringify(results, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
