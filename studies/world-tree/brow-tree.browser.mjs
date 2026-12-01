// The World Tree as the player meets it, from a free camera in the real app: on the Ymir's brow map (seeds 5, 11 and
// 42) and on the old strand map (the `arena` experiment off), at the close, usual and widest zooms of a desktop window
// and a portrait phone, and the title; with the count of what the branch sends (shapes, path points, leaves).
//   node studies/world-tree/brow-tree.browser.mjs OUT [MAPS] [SIZES]
// MAPS: brow5,brow11,brow42,old5 (default all). SIZES: desk,phone. Writes OUT/<map>-<size>-<view>.png and counts.json.
// DENSITY=0.7|0.5|0.35 draws the sprays at that density (`sprayDensity`).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, process.argv[2] ?? 'artifacts/refactor/opus-tree/before');
const maps = (process.argv[3] ?? 'brow5,brow11,brow42,old5').split(',');
const sizes = (process.argv[4] ?? 'desk,phone').split(',');
const dims = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
await mkdir(out, { recursive: true });
let counts = {};
try { counts = JSON.parse(await readFile(resolve(out, 'counts.json'), 'utf8')); } catch { counts = {}; }
const server = await createServer({ root, logLevel: 'silent', optimizeDeps: { noDiscovery: true, entries: [] }, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  const port = server.httpServer.address().port;
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const size of sizes)
    for (const name of maps) {
      const touch = size === 'phone',
        seed = Number(name.replace(/\D/g, '')),
        context = await browser.newContext({ viewport: dims[size], hasTouch: touch, deviceScaleFactor: 1 });
      await context.addInitScript((on) => localStorage.setItem('midgard.experiments', JSON.stringify({ arena: on, bosses: true })), name.startsWith('brow'));
      const page = await context.newPage(),
        errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
      const frames = (n) =>
        page.evaluate((n) => {
          for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock = (window.clock ?? 0) + 0.1));
        }, n);
      await page.evaluate(() => goldfantasy.host.stop());
      // DENSITY=0.7|0.5|0.35 sets how sparse the World Tree's sprays are (`sprayDensity`) before the game is made.
      if (process.env.DENSITY)
        await page.evaluate(async (level) => {
          (await import('/packages/native-renderer/src/world-tree-bough.ts')).sprayDensity.level = level;
        }, Number(process.env.DENSITY));
      await frames(40);
      if (name === 'old5') await page.screenshot({ path: resolve(out, `title-${size}.png`) });
      const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
      if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
      else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(30);
      const info = await page.evaluate(async (size) => {
        const { project } = await import('/packages/engine/src/geometry.ts'),
          { worldTreeFoot } = await import('/packages/engine/src/world-tree-bough.ts'),
          { branchPlan } = await import('/packages/native-renderer/src/world-tree.ts'),
          { GameAppState, widestZoom } = await import('/apps/web/src/native/game-app-state.ts'),
          { wreathPieces } = await import('/packages/native-renderer/src/world-wreath.ts'),
          game = goldfantasy.app.gameSession.game,
          town = game.town,
          g = worldTreeFoot(town.map()),
          foot = project(g.x, g.y);
        town.titleShowcase = true;
        town.editHour?.(11);
        for (const canvas of document.querySelectorAll('canvas')) if (canvas !== goldfantasy.host.element) canvas.style.visibility = 'hidden';
        const widest = widestZoom(game),
          // The piece of the wreath nearest the foot, and one gold piece in the play area if any.
          pieces = wreathPieces(town.map()),
          near = pieces.map((p) => p.bounds).sort((a, b) => Math.hypot(a.x + a.w / 2 - foot.x, a.y - foot.y) - Math.hypot(b.x + b.w / 2 - foot.x, b.y - foot.y))[0];
        window.views = {
          overview: [size === 'phone' ? 0.3 : 0.62, 120, -380],
          widest: [widest, 110, -160],
          usual: [widest * GameAppState.zoomStep ** 4, 90, -110],
          close: [7, 60, -60],
          foot: [4.5, -40, 0],
          wreath: [widest * GameAppState.zoomStep ** 2, near.x + near.w / 2 - foot.x, near.y + near.h / 2 - foot.y],
        };
        window.look = (view) => {
          const [zoom, dx, dy] = views[view];
          for (let i = 0; i < 12; i++) {
            game.camera.x = foot.x + dx;
            game.camera.y = foot.y + dy;
            game.camera.zoom = zoom;
            game.zoomGoal = -1;
            goldfantasy.host.render((window.clock += 0.05));
          }
        };
        // What the branch sends that is shown on the screen: shapes, and points (a line's end one, a cubic's three).
        window.tally = () => {
          const s = game.renderer ?? game.world ?? {},
            tree = s.worldTree ?? s.worldTreeGrown;
          const n = { shapes: 0, points: 0, leaves: tree?.leaves.length ?? 0 };
          const walk = (node, shown) => {
            const on = shown && node.alpha !== 0;
            if (node.children) for (const c of node.children) walk(c, on);
            else if (node.commands && on) {
              n.shapes++;
              for (const c of node.commands) n.points += Math.max(0, (c.length - 1) / 2);
            }
          };
          if (tree) walk(tree.upper, true);
          return n;
        };
        return { foot, plan: branchPlan(town.map()), widest };
      }, size);
      const key = `${name}-${size}`;
      counts[key] = { plan: info.plan, widest: info.widest };
      for (const view of ['overview', 'widest', 'usual', 'close', 'foot', 'wreath']) {
        await page.evaluate((view) => look(view), view);
        await page.screenshot({ path: resolve(out, `${key}-${view}.png`) });
        counts[key][view] = await page.evaluate(() => tally());
      }
      console.log(key, JSON.stringify(counts[key]), errors.slice(0, 3));
      await context.close();
    }
  await writeFile(resolve(out, 'counts.json'), JSON.stringify(counts, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
