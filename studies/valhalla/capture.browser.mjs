// A fallen tree child taken up to Valhalla (`valhalla-rise.ts`): each study variant (body, soul, both) on the Combat
// Simulator's field, every frame from the fall, one child close up and a line losing several at the usual zoom.
//   node studies/valhalla/capture.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : '/tmp/claude-1000/s/555682106192/scratchpad/valhalla/frames');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-valhalla'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const sets = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const views = {
    desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  };
  for (const [viewName, options] of Object.entries(views)) {
    const page = await browser.newPage(options);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
    await page.evaluate(async () => {
      goldfantasy.host.stop();
      window.clock = 100;
      window.m = {
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        geometry: await import('/packages/engine/src/geometry.ts'),
        exp: await import('/packages/engine/src/experiments.ts'),
        v: await import('/packages/native-renderer/src/valhalla-rise.ts'),
      };
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
      g.paused = true;
      window.odin = t.folk.find((p) => p.name === 'Odin');
      window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
    });
    const stage = (children, tier, variant, feather) => page.evaluate(({ children, tier, variant, feather }) => {
      const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town;
      m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
      m.v.valhallaRules.variant = variant;
      m.v.valhallaRules.feather = feather;
      t.folk.splice(0, t.folk.length, odin);
      t.beasts.length = 0;
      odin.position = { x: mid.x - 12, y: mid.y + 12 };
      odin.path = [];
      window.line = [];
      for (let i = 0; i < children; ++i) {
        const q = m.sprouts.makeSprout(t, i % 3, mid, i % 2 ? 'warrior' : 'worker');
        q.level = tier;
        q.position = { x: mid.x + (i - (children - 1) / 2) * 0.5 / Math.SQRT2, y: mid.y - (i - (children - 1) / 2) * 0.5 / Math.SQRT2 };
        line.push({ q, at: { ...q.position } });
      }
    }, { children, tier, variant, feather });
    const view = (zoom) => page.evaluate((zoom) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(mid.x, mid.y);
      g.camera.zoom = zoom; g.zoomGoal = zoom; g.camera.x = p.x; g.camera.y = p.y - 14;
    }, zoom);
    const step = (kill) => page.evaluate((kill) => {
      const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
      for (const { q, at } of line) if (q.health > 0) { q.position = { ...at }; q.path = []; }
      if (kill >= 0 && line[kill]) t.strikeDown(line[kill].q, 'Struck down');
      t.advance(1 / 60);
      for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
      goldfantasy.host.render((window.clock += 1 / 60));
    }, kill);
    const cases = [];
    for (const variant of ['body', 'soul', 'both']) {
      if (viewName === 'desk') cases.push({ name: `${variant}-close`, variant, children: 1, tier: 1, zoom: 6, kills: [0], frames: 100 });
      cases.push({ name: `${variant}-line`, variant, children: 12, tier: 1, zoom: viewName === 'desk' ? 2.46 : 2.2, kills: [1, 4, 6, 7, 9, 10], every: 9, frames: 150 });
    }
    if (viewName === 'desk') cases.push({ name: 'feather-tier3', variant: 'both', children: 1, tier: 3, zoom: 5, kills: [0], frames: 150, feather: true });
    for (const c of cases) {
      await stage(c.children, c.tier, c.variant, !!c.feather);
      await view(c.zoom);
      for (let i = 0; i < 20; ++i) await step(-1);
      const files = [];
      for (let i = 0; i < c.frames; ++i) {
        const k = c.every ? (i % c.every === 0 ? c.kills[i / c.every] ?? -1 : -1) : i === 0 ? 0 : -1;
        await step(k);
        const file = `${viewName}-${c.name}-${String(i).padStart(3, '0')}.png`;
        await page.screenshot({ path: resolve(out, file) });
        files.push(file);
      }
      sets.push({ view: viewName, ...c, files });
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'frames.json'), JSON.stringify({ sets, errors }, null, 1));
console.log(`${sets.length} sets, ${errors.length} errors → ${out}`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
