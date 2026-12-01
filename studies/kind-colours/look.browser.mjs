// The kinds of tree child told apart by their clothes, in the real app's Combat Simulator field.
// Writes, per label: a line-up of each kind at tiers 1 to 3 at the close, usual and widest zoom; a mixed crowd of 160
// on grass and on snow among raiders at the three zooms; with `kindUpgrades` off too; and the cached-look counts.
//   node studies/kind-colours/look.browser.mjs <label> [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  label = args[0] ?? 'now',
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/kind-colours/shots');
await mkdir(out, { recursive: true });
const viewport = { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const counts = {};
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`;
  for (const [ground, upgrades, scene] of [['grass', true, 'lineup'], ['grass', true, 'crowd'], ['snow', true, 'crowd'], ['grass', false, 'lineup'], ['grass', false, 'crowd']]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 }),
      page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 30)); }, n);
    await frames(4);
    await page.evaluate(async ({ ground, upgrades }) => {
      const sim = await import('/apps/web/src/native/combat-simulator.ts'),
        ex = await import('/packages/engine/src/experiments.ts');
      ex.setExperiments({ kindUpgrades: upgrades });
      const app = goldfantasy.app;
      app.combatSetup = { ...sim.presetSetup('first-one'), ground, children: 1, gear: {}, foes: { plain: 0, swarm: 0, brute: 0, spitter: 0 } };
      app.requested = 'CombatSimulator';
    }, { ground, upgrades });
    await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'CombatSimulator' && !!goldfantasy.app.editorSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await frames(10);
    const result = await page.evaluate(async ({ scene, ground }) => {
      const g = goldfantasy.app.editorSession.game, t = g.town;
      const sprouts = await import('/packages/engine/src/sprouts.ts'),
        geo = await import('/packages/engine/src/geometry.ts'),
        numeric = await import('/packages/engine/src/numeric.ts'),
        monsters = await import('/packages/engine/src/town-monsters.ts'),
        combat = await import('/packages/engine/src/combat-events.ts'),
        look = await import('/packages/native-renderer/src/world-sprouts.ts'),
        appearance = await import('/packages/native-renderer/src/sprout-appearance.ts'),
        state = await import('/apps/web/src/native/game-app-state.ts');
      const odin = t.folk[0];
      for (const p of t.folk.slice(1)) p.health = 0;
      t.folk.length = 1;
      const at = { x: 32, y: 32 }, kinds = ['worker', 'warrior', 'archer', 'mage', 'breaker'];
      const made = [];
      if (scene === 'lineup') {
        kinds.forEach((kind, row) => {
          for (let tier = 1; tier <= 3; ++tier) {
            // A screen-aligned grid: tiers across, kinds down.
            const base = geo.project(at.x, at.y), spot = geo.unproject(base.x + (tier - 2) * 28, base.y + (row - 2) * 26);
            const p = sprouts.makeSprout(t, (row + tier) % 3, spot, kind);
            p.position = spot;
            p.path = [];
            p.level = tier;
            made.push(p);
          }
        });
        odin.position = { x: at.x - 3, y: at.y - 3 };
      } else {
        for (let i = 0; i < 160; ++i) {
          const a = i * 2.39996, r = 0.5 + 0.36 * Math.sqrt(i);
          const p = sprouts.makeSprout(t, Math.floor(numeric.hash01(5, i, 9) * 4), t.grid.nearestWalkable({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }), kinds[i % 5]);
          const u = numeric.hash01(5, i, 77);
          p.level = u < 0.4 ? 1 : u < 0.75 ? 2 : 3;
          made.push(p);
        }
        const ranks = Array.from({ length: 60 }, (_, i) => (i % 10 === 0 ? combat.MonsterRank.Brute : i % 3 ? combat.MonsterRank.Swarmer : combat.MonsterRank.Grunt));
        monsters.sendRanks(t, 0, ranks).forEach((m, i) => {
          const a = i * 2.39996, r = 6.5 + 0.3 * Math.sqrt(i);
          m.position = t.grid.nearestWalkable({ x: at.x + 2 + Math.cos(a) * r, y: at.y + Math.sin(a) * r });
          m.path = [];
        });
        odin.position = t.grid.nearestWalkable({ x: at.x - 1, y: at.y - 1 });
      }
      // Snow lies on the ground of the snow field.
      if (ground === 'snow') t.weather().settle(1);
      t.tick(0);
      g.paused = true;
      // Distinct looks the pool and the crowd cards are keyed by: the look, and the look with what is held.
      const seed = t.seed ?? 5, keys = new Set(), held = new Set(), dyes = new Set();
      for (const p of made) {
        const l = look.sproutLook(p, seed), k = appearance.sproutLookKey(l), hand = look.sproutHand(p, null, false);
        keys.add(k);
        held.add(`${k}|${hand?.visual ?? ''}/${hand?.tier ?? 0}`);
        dyes.add(appearance.sproutInk('cloth', l).join(','));
      }
      const middle = geo.project(at.x, at.y);
      window.zoomTo = (which) => {
        const widest = state.widestZoom({ touchMode: false, viewWidth: innerWidth, viewHeight: innerHeight });
        const z = which === 'wide' ? widest : which === 'close' ? 4.5 : widest * Math.pow(state.GameAppState.zoomStep, 4);
        g.setView({ x: middle.x, y: middle.y - 8, zoom: z });
        return z;
      };
      return { looks: keys.size, held: held.size, dyes: dyes.size };
    }, { scene, ground });
    counts[`${ground}-${upgrades ? 'up' : 'plain'}-${scene}`] = result;
    for (const zoom of ['close', 'usual', 'wide']) {
      const z = await page.evaluate((z) => zoomTo(z), zoom);
      await frames(12);
      // The line-up spans about 90 by 140 world pixels round the middle; the crowd a wider square.
      const [w, h] = scene === 'lineup' ? [100, 150] : zoom === 'close' ? [800 / z, 600 / z] : [300, 220];
      const cw = Math.min(viewport.width, Math.round(w * z)), ch = Math.min(viewport.height, Math.round(h * z));
      const clip = { x: Math.round((viewport.width - cw) / 2), y: Math.round((viewport.height - ch) / 2 + (scene === 'lineup' ? 0 : 0)), width: cw, height: ch };
      await page.screenshot({ path: resolve(out, `${label}-${ground}-${upgrades ? 'up' : 'plain'}-${scene}-${zoom}.png`), clip });
    }
    console.log('done', ground, upgrades, scene, result);
    await context.close();
  }
  await writeFile(resolve(out, `${label}-counts.json`), JSON.stringify(counts, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
