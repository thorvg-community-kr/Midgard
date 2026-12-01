// Cold navigation to the interactive title and the first playable shore of a production build.
// npm run build && node studies/perf/startup.browser.mjs dist
// node studies/perf/startup.browser.mjs before/dist after/dist --runs 3 --json timings.json
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { runs: { type: 'string', default: '3' }, json: { type: 'string' } },
});
const runs = Number(values.runs);
assert.ok(Number.isSafeInteger(runs) && runs > 0);
const builds = positionals.length ? positionals : ['dist'];
const servers = [], results = [];
const viewport = { width: 1280, height: 720 };

async function measure(url, skip) {
  const browser = await chromium.launch({
    headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage({ viewport }), errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(90000);
    await page.addInitScript(() => {
      const marks = window.startupTimes = {};
      document.addEventListener('pointerdown', () => {
        if (document.querySelector('#startup')) marks.logoPress = performance.now();
        else if (!marks.newGamePress) marks.newGamePress = performance.now();
      }, true);
      const sample = () => {
        const app = window.goldfantasy?.app, now = performance.now();
        if (document.querySelector('#startup')?.dataset.ready) marks.logo ??= now;
        if (!document.querySelector('#startup') && app?.command('scene.is-title')) marks.title ??= now;
        if (app?.saga) marks.saga ??= now;
        if (app?.command('scene.is-game') && !app.command('scene.is-transitioning')) marks.shore = now;
        else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (skip) {
      await page.waitForSelector('#startup[data-ready="true"]');
      await page.mouse.click(32, 32);
    }
    await page.waitForFunction(() => startupTimes.title || document.querySelector('#startup-error'));
    const button = await page.evaluate(() => {
      if (!window.goldfantasy) throw Error(document.querySelector('#startup-error')?.textContent);
      return goldfantasy.app.overlay.controls.find((control) => control.id === 'new-game').bounds;
    });
    await page.mouse.click(button.x + button.w / 2, button.y + button.h / 2);
    await page.waitForFunction(() => startupTimes.saga);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => startupTimes.shore);
    const result = await page.evaluate(async () => {
      const { app, host } = goldfantasy, gl = document.querySelector('#world').getContext('webgl2'),
        info = gl.getExtension('WEBGL_debug_renderer_info');
      const result = {
        marks: Object.fromEntries(Object.entries(startupTimes).map(([key, ms]) => [key, Math.round(ms)])),
        seed: app.gameSession.game.town.world.seed(), renderer: host.canvas.renderer,
        gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null,
      };
      await goldfantasy.dispose();
      return result;
    });
    assert.deepEqual(errors, []);
    assert.equal(result.seed, 5);
    assert.equal(result.renderer, 'gl');
    return result;
  } finally {
    await browser.close();
  }
}

try {
  for (const build of builds)
    servers.push(await preview({ build: { outDir: resolve(build) }, preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' }));
  for (let run = 1; run <= runs; ++run) {
    const order = builds.map((_, i) => i);
    if (run % 2 === 0) order.reverse();
    for (const skip of [false, true]) {
      for (const index of order) {
        const server = servers[index], url = new URL(server.config.base, server.resolvedUrls.local[0]);
        url.search = 'test&seed=5';
        const sample = { build: builds[index], run, skip, ...await measure(url.href, skip) };
        results.push(sample);
        console.log(JSON.stringify(sample));
      }
    }
  }
} finally {
  await Promise.all(servers.map((server) => server.close()));
}
if (values.json) await writeFile(values.json, JSON.stringify({ viewport, results }, null, 2) + '\n');
