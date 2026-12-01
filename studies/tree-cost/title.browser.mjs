// What a frame of the title costs with the title's still view composed wide (the range, the saddle, the lake and the
// World Tree's branch) or near, for one or two trees of the source in turn: driven frames of 1/60 s through the real
// app (gl.finish after each), the script's work, ThorVG's update and draw, and what is sent to ThorVG.
//   node studies/tree-cost/title.browser.mjs [--roots .base,.] [--views desk,phone] [--framing wide|near|own]
//       [--frames 600] [--turns 3] [--shots DIR] [--json FILE]
// `wide` sets the composition of `wideFraming` below on `showcaseRules` (the title's own, `title-session.ts`); `own`
// keeps whatever the tree of the source has.
import { mkdir, writeFile } from 'node:fs/promises';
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
const viewNames = arg('views', 'desk,phone').split(','), framing = arg('framing', 'wide'), count = Number(arg('frames', 600)), turns = Number(arg('turns', 1));
const shots = arg('shots', null);
const views = {
  desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};
/** The wide compositions the title's maker chose first (its gallery, `opus-title2`: zoom 0.85 on a desktop). */
export const wideFraming = {
  wide: { at: { x: 0.3, y: 0.66 }, across: 1700, down: 1060 },
  upright: { at: { x: 0.5, y: 0.5 }, across: 480, down: 1050 },
};
const servers = await Promise.all(roots.map((r) => createServer({ root: r, configFile: resolve(r, 'vite.config.ts'), cacheDir: resolve(r, '.vite-perf'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } })));
const q = (v, p) => { const s = [...v].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
const sum = (v) => ({ median: q(v, 0.5), p95: q(v, 0.95), p99: q(v, 0.99), max: +Math.max(...v).toFixed(1), mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) });
let browser;
const results = [];
try {
  for (const s of servers) await listenLocal(s);
  if (shots) await mkdir(resolve(shots), { recursive: true });
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (let turn = 0; turn < turns; ++turn)
    for (const view of viewNames)
      for (let k = 0; k < roots.length; ++k) {
        const context = await browser.newContext(views[view]);
        const page = await context.newPage();
        if (process.env.HIDE) await page.addInitScript(() => { window.hideTrees = true; });
        page.on('pageerror', (e) => console.log('page error', e.message));
        await page.goto(`http://127.0.0.1:${servers[k].httpServer.address().port}/?test&renderer=gl`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
        let cdp = null, trace = null;
        const events = [];
        if (process.env.TRACE) {
          trace = await context.newCDPSession(page);
          trace.on('Tracing.dataCollected', (e) => events.push(...e.value));
          await trace.send('Tracing.start', { categories: 'devtools.timeline,v8,disabled-by-default-v8.gc,gpu', transferMode: 'ReportEvents' });
        }
        if (process.env.PROFILE) {
          cdp = await context.newCDPSession(page);
          await cdp.send('Profiler.enable');
          await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
          await cdp.send('Profiler.start');
        }
        const r = await page.evaluate(async ({ framing, wideFraming, count }) => {
          const { host, app } = goldfantasy;
          host.stop();
          const title = await import('/apps/web/src/native/title-session.ts');
          if (framing === 'wide') Object.assign(title.showcaseRules, wideFraming, { zoom: [0.5, 1.6] });
          if (framing === 'near') Object.assign(title.showcaseRules, { wide: { at: { x: 0.34, y: 0.6 }, across: 1000, down: 640 }, upright: { at: { x: 0.5, y: 0.44 }, across: 300, down: 700 } });
          const tvg = host.tvg, parts = {};
          const count1 = (cls, method, name) => {
            const proto = tvg[cls].prototype, original = proto[method];
            if (!original || original.counted) return;
            const wrapped = function (...a) { parts[name] = (parts[name] ?? 0) + 1; return original.apply(this, a); };
            wrapped.counted = true;
            proto[method] = wrapped;
          };
          count1('Shape', 'appendPath', 'paths');
          count1('Shape', 'fill', 'fills');
          for (const cls of ['Shape', 'Scene', 'Picture']) count1(cls, 'transform', 'transforms');
          const time = (target, method, name) => {
            const original = target[method];
            target[method] = function (...a) { const t = performance.now(); try { return original.apply(this, a); } finally { parts[name] = (parts[name] ?? 0) + performance.now() - t; } };
          };
          time(app, 'render', 'js');
          time(host.world.canvas, 'update', 'tvg update');
          time(host.world.canvas, 'render', 'tvg render');
          const gl = host.world.element.getContext('webgl2');
          let clock = 100;
          // HIDE=1: the trees left out, to tell what they cost.
          if (window.hideTrees) { const rr = app.preview.renderer; for (let i = 0; i < 3; i++) host.render((clock += 1 / 60)); for (const row of rr.rowTrees) for (const c of row.children) c.opacity(0); }
          for (let i = 0; i < 90; i++) host.render((clock += 1 / 60));
          const cardsMod = await import('/packages/native-renderer/src/tree-cards.ts').catch(() => null);
          const records = [];
          for (let i = 0; i < count; i++) {
            for (const key of Object.keys(parts)) delete parts[key];
            const t = performance.now();
            host.render((clock += 1 / 60));
            gl.finish();
            records.push({ frame: performance.now() - t, ...parts, made: cardsMod?.treeCardCounts.made ?? 0 });
          }
          // Trees drawn: the tree scenes of the rows in view.
          const r = app.preview.renderer ?? app.preview.game?.renderer, rows = r?.rowTrees ?? [];
          let trees = 0;
          for (const row of rows) if (row.alpha) trees += row.children.length;
          const cards = await import('/packages/native-renderer/src/tree-cards.ts').catch(() => null);
          return { records, zoom: app.preview.view().zoom, trees, cards: cards ? { ...cards.treeCardCounts } : null };
        }, { framing, wideFraming, count });
        if (trace) {
          const done = new Promise((r) => trace.once('Tracing.tracingComplete', r));
          await trace.send('Tracing.end');
          await done;
          const long = events.filter((e) => e.ph === 'X' && e.dur > 20000).map((e) => `${(e.dur / 1000).toFixed(0)} ms ${e.name} ${e.cat}`);
          console.log('long events', JSON.stringify(long.slice(0, 40)));
        }
        if (cdp) {
          const { profile } = await cdp.send('Profiler.stop');
          const byId = new Map(profile.nodes.map((n) => [n.id, n])), self = new Map();
          const label = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
          // Only the samples of the longest stretch: time deltas summed by node, self time.
          profile.samples.forEach((id, i) => { const l = label(byId.get(id)); self.set(l, (self.get(l) ?? 0) + profile.timeDeltas[i] / 1000); });
          await writeFile(resolve(process.env.PROFILE), [...self].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k, v]) => `${v.toFixed(1).padStart(8)} ms  ${k}`).join('\n'));
        }
        const pick = (name) => r.records.map((x) => x[name] ?? 0);
        const out = { side: sides[k], view, turn, zoom: +r.zoom.toFixed(3), trees: r.trees, cards: r.cards, frame: sum(pick('frame')), js: sum(pick('js')), update: sum(pick('tvg update')), render: sum(pick('tvg render')),
          over33: pick('frame').filter((v) => v > 33.3).length, slow: r.records.map((x, i) => [i, +x.frame.toFixed(0), +(x['tvg render'] ?? 0).toFixed(0), +(x.js ?? 0).toFixed(0), x.made]).filter((x) => x[1] > 33), paths: sum(pick('paths')), fills: sum(pick('fills')), transforms: sum(pick('transforms')) };
        results.push(out);
        console.log(JSON.stringify(out));
        if (shots) await page.screenshot({ path: resolve(shots, `title-${framing}-${view}-${sides[k]}.png`) });
        await context.close();
      }
  const json = arg('json', null);
  if (json) await writeFile(resolve(json), JSON.stringify(results, null, 2));
} finally {
  await browser?.close();
  for (const s of servers) await s.close();
}
