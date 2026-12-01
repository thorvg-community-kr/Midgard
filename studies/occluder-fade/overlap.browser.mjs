// Scenery standing one in front of the other over Odin, in the real app on the brow map (seed 5): where two rock forms
// overlap in front of him, and where a peak stands behind a wood in front of him. For one or two trees of the source
// (`--roots BEFORE,AFTER`) it lists every tree, peak, rib, bed or outcrop whose drawing covers him and how far each
// has thinned after half a second, and keeps a picture of each (`overlap-*` and `wood-*` in `--out`).
//   node studies/occluder-fade/overlap.browser.mjs [--roots .base,.] [--out artifacts/refactor/opus-perf4/captures]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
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
const out = resolve(arg('out', 'artifacts/refactor/opus-perf4/captures'));
await mkdir(out, { recursive: true });
let shots = [];
try { shots = JSON.parse(await readFile(resolve(out, 'shots.json'), 'utf8')); } catch { shots = []; }
const servers = await Promise.all(roots.map((r) => createServer({ root: r, configFile: resolve(r, 'vite.config.ts'), cacheDir: resolve(r, '.vite-perf'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } })));
let browser;
try {
  for (const s of servers) await listenLocal(s);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (let k = 0; k < roots.length; ++k) {
    const side = sides[k], context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await context.addInitScript(() => {
      localStorage.setItem('midgard.guide', JSON.stringify({ focus: false, cards: false }));
      localStorage.setItem('midgard.experiments', JSON.stringify({ arena: true, merge: false }));
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    page.on('console', (m) => m.text().startsWith('forms') && console.log(side, m.text()));
    await page.goto(`http://127.0.0.1:${servers[k].httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    const frames = (n, dt = 1 / 60) => page.evaluate(({ n, dt }) => {
      for (let i = 0; i < n; i++) { goldfantasy.app.gameSession?.game.town.beasts.splice(0); goldfantasy.host.render((window.clock += dt)); }
    }, { n, dt });
    await frames(4, 0.16);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8, 0.16);
    await page.keyboard.press('Escape');
    await frames(40, 0.16);
    await page.mouse.move(1380, 860);
    // Every place Odin could stand, and what of the scenery covers him there.
    const places = await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game, t = g.town, r = g.renderer;
      (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ stream: false });
      const { depthKeyOf } = await import('/packages/native-renderer/src/world-depth.ts');
      const { project } = await import('/packages/engine/src/geometry.ts');
      const box = (scene) => {
        let l = Infinity, tp = Infinity, rt = -Infinity, b = -Infinity;
        const at = (x, y) => { l = Math.min(l, x); tp = Math.min(tp, y); rt = Math.max(rt, x); b = Math.max(b, y); };
        for (const c of scene.children ?? []) for (const m of c.commands ?? []) {
          if (m[0] === 'M' || m[0] === 'L') at(m[1], m[2]);
          else if (m[0] === 'C') { at(m[1], m[2]); at(m[3], m[4]); at(m[5], m[6]); }
        }
        return { l, t: tp, r: rt, b };
      };
      const forms = [];
      r.rowTrees.forEach((row) => row.children.forEach((scene) => {
        const key = depthKeyOf(scene) ?? '';
        if (!/^(tree|peak|bed|outcrop|stone):/.test(key)) return;
        const [, x, y] = key.split(':').map(Number);
        forms.push({ key, kind: key.split(':')[0], foot: project(x + 0.5, y + 0.5).y, ...box(scene) });
      }));
      window.forms = forms;
      const open = t.home.open ?? t.grid, W = t.world.width(), H = t.world.height(), camp = t.world.camp(), found = { overlap: null, wood: null, form: null };
      const kinds = {};
      for (const f of forms) kinds[f.kind] = (kinds[f.kind] ?? 0) + 1;
      console.log('forms', JSON.stringify(kinds));
      for (let y = 1; y < H - 1; ++y) for (let x = 1; x < W - 1; ++x) {
        if (!open.walkable({ x: x + 0.5, y: y + 0.5 })) continue;
        const at = project(x + 0.5, y + 0.5), me = { l: at.x - 12, r: at.x + 12, t: at.y - 48, b: at.y - 8 };
        const over = forms.filter((f) => f.foot > at.y + 12 && f.l < me.l && f.r > me.r && f.t < me.t && f.b > me.b);
        const rocks = over.filter((f) => f.kind !== 'tree' && f.kind !== 'stone'), trees = over.filter((f) => f.kind === 'tree');
        const d = Math.hypot(x - camp.x, y - camp.y);
        if (rocks.length >= 2 && (!found.overlap || d < found.overlap.d)) found.overlap = { x, y, d, keys: over.map((f) => f.key) };
        if (rocks.length >= 1 && trees.length >= 1 && (!found.wood || d < found.wood.d)) found.wood = { x, y, d, keys: over.map((f) => f.key) };
        const unthinned = over.filter((f) => f.kind === 'bed' || f.kind === 'outcrop');
        if (unthinned.length && rocks.length >= 2 && (!found.form || d < found.form.d)) found.form = { x, y, d, keys: over.map((f) => f.key) };
      }
      return found;
    });
    for (const [name, place, label] of [['overlap', places.overlap, 'Odin behind two rock forms one over the other'], ['wood', places.wood, 'Odin behind a peak behind a wood'], ['form', places.form, 'Odin behind a peak and a rib or bed of rock']]) {
      if (!place) { console.log(side, name, 'none found'); continue; }
      await page.evaluate((place) => {
        const t = goldfantasy.app.gameSession.game.town, o = t.folk.find((p) => p.race !== 3);
        o.position = { x: place.x + 0.5, y: place.y + 0.5 }; o.path = [];
        goldfantasy.app.gameSession.game.paused = false;
      }, place);
      await frames(40);
      const thin = await page.evaluate((keys) => {
        const r = goldfantasy.app.gameSession.game.renderer, alpha = {};
        return import('/packages/native-renderer/src/world-depth.ts').then(({ depthKeyOf }) => {
          r.rowTrees.forEach((row) => row.children.forEach((scene) => { const key = depthKeyOf(scene); if (keys.includes(key)) alpha[key] = scene.alpha; }));
          return alpha;
        });
      }, place.keys);
      console.log(side, name, JSON.stringify({ at: [place.x, place.y], thin }));
      const file = `${name}-${side}.png`;
      await page.screenshot({ path: resolve(out, file) });
      shots = shots.filter((s) => s.file !== file);
      shots.push({ file, label: `${label} (${Object.entries(thin).map(([k, a]) => `${k.split(':')[0]} ${a}`).join(', ')})`, side });
    }
    await context.close();
  }
  await writeFile(resolve(out, 'shots.json'), JSON.stringify(shots, null, 2));
} finally {
  await browser?.close();
  for (const s of servers) await s.close();
}
