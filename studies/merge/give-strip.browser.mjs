// A tree across four presses of Give life in the real app (the user, 2026-12-01: "the white silhouette that appears
// when mashing doesn't seem to appear properly"): on a green fir, a russet fir and a snow tree, a crop before and after
// each press, desktop (E) and phone (a tap on the tree). `--mashing=off` plays the shipped hold-only rule.
//   node studies/merge/give-strip.browser.mjs [--mashing=off] [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  mashing = !args.includes('--mashing=off'),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-rounds2/give-strip');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const log = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of ['desk', 'phone']) {
    const phone = device === 'phone',
      context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, deviceScaleFactor: 1 }),
      page = await context.newPage();
    await context.addInitScript((mashing) => localStorage.setItem('midgard.experiments', JSON.stringify({ mashing })), mashing);
    page.on('pageerror', (e) => log.push(`page error ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
    await frames(4);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    phone ? await page.touchscreen.tap(start.x + start.w / 2, start.y + start.h / 2) : await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await frames(30);
    await page.evaluate(async () => {
      (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
      window.m = {
        sprouts: await import('/packages/engine/src/sprouts.ts'), map: await import('/packages/engine/src/world-map.ts'),
        arc: await import('/apps/web/src/native/odin-arc.ts'), geo: await import('/packages/engine/src/geometry.ts'),
      };
    });
    if (!phone) await page.mouse.move(8, 8);
    for (const species of ['GreenFir', 'RussetFir', 'SnowTree']) {
      // Odin beside the nearest tree of that kind he can give life, nothing else about.
      const found = await page.evaluate((name) => {
        const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0], w = t.world.width();
        t.beasts.length = 0;
        t.giving = null;
        let best = null, gap = 1e9;
        for (let y = 0; y < t.world.height(); ++y) for (let x = 0; x < w; ++x) {
          const n = t.world.at(x, y).trees;
          if (!n || m.sprouts.treeSpecies(t.world, x, y, n - 1) !== m.sprouts.TreeSpecies[name]) continue;
          const f = m.map.treePosition(t.world, x, y, n - 1), d = Math.hypot(f.x - o.position.x, f.y - o.position.y);
          const stand = t.grid.nearestWalkable({ x: f.x + 0.8, y: f.y + 0.5 });
          if (d < gap && Math.hypot(stand.x - f.x, stand.y - f.y) < 1.3) [best, gap] = [{ cell: y * w + x, foot: f, stand }, d];
        }
        if (!best) return null;
        o.position = best.stand;
        o.path = [];
        // Room and mana, so every tree may be given life; the land beyond counts too for the snow tree.
        o.purse = 0;
        return best;
      }, species);
      if (!found) { log.push(`${device} ${species}: none`); continue; }
      await frames(40);
      const tree = await page.evaluate((foot) => {
        const g = goldfantasy.app.gameSession.game, s = m.geo.project(foot.x, foot.y), c = g.camera;
        return { x: (s.x - c.x) * c.zoom + g.viewWidth / 2, y: (s.y - c.y) * c.zoom + g.viewHeight / 2 };
      }, found.foot);
      const crop = { x: Math.max(0, tree.x - 70), y: Math.max(0, tree.y - 130), width: 140, height: 150 };
      const shot = (n) => page.screenshot({ path: resolve(out, `${mashing ? 'mash' : 'hold'}-${device}-${species}-${n}.png`), clip: crop });
      await shot(0);
      const steps = [];
      for (let i = 1; i <= 4; ++i) {
        if (phone) await page.touchscreen.tap(tree.x, tree.y - 30);
        else await page.keyboard.press('KeyE');
        // A beat between presses: three tenths of a second.
        for (let k = 0; k < 18; ++k) await page.evaluate(() => { goldfantasy.app.gameSession.game.town.advance(1 / 60); goldfantasy.host.render((window.clock += 1 / 60)); });
        steps.push(await page.evaluate(() => { const g = goldfantasy.app.gameSession.game.town.giving; return g ? +g.done.toFixed(2) : null; }));
        await shot(i);
      }
      const kids = await page.evaluate((cell) => goldfantasy.app.gameSession.game.town.world.tiles[cell].trees, found.cell);
      log.push(`${device} ${species} ${mashing ? 'mashing' : 'hold only'}: giving after each press ${JSON.stringify(steps)}; trees left on the cell ${kids}`);
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, `${mashing ? 'mash' : 'hold'}-log.txt`), log.join('\n') + '\n');
console.log(log.join('\n'));
