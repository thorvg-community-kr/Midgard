// Captures of the season's look sweeping over the scenery and of the thinning in front of the fight, in the real app
// on the brow map (seed 5, the frost's step), for one or two trees of the source (`--roots BEFORE,AFTER`):
//   snow-*    the lying snow crosses into the snowy look; the frames after it, one sixtieth of a second apart
//   settled-* the snow lying whole, every row drawn again: the same picture before and after
//   fade-*    a boss behind the saddle's peaks and a knot of the horde behind a wood, thinning
// The world canvas of each settled shot is kept as raw pixels, so `--roots` can tell how many differ.
//   node studies/snow-settle/capture.browser.mjs [--roots .base,.] [--out artifacts/refactor/opus-perf4/captures]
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
const out = resolve(arg('out', 'artifacts/refactor/opus-perf4/captures'));
await mkdir(out, { recursive: true });
const servers = await Promise.all(roots.map((r) => createServer({ root: r, configFile: resolve(r, 'vite.config.ts'), cacheDir: resolve(r, '.vite-perf'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } })));
let browser;
const shots = [];
try {
  for (const s of servers) await listenLocal(s);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (let k = 0; k < roots.length; ++k) {
    const side = sides[k], context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await context.addInitScript(() => {
      localStorage.setItem('midgard.guide', JSON.stringify({ focus: false, cards: false }));
      localStorage.setItem('midgard.experiments', JSON.stringify({ arena: true, bosses: true, merge: false }));
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${servers[k].httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    // While `window.calm` holds, no creature stands in the picture of the snow.
    const frames = (n, dt = 1 / 60) => page.evaluate(({ n, dt }) => {
      for (let i = 0; i < n; i++) {
        const game = goldfantasy.app.gameSession?.game;
        if (window.calm) game?.town.beasts.splice(0);
        // The view held on Odin, where the scene was set.
        if (window.odin && game) { game.camera.x = (window.odin.position.x - window.odin.position.y) * 32; game.camera.y = (window.odin.position.x + window.odin.position.y) * 16 - 40; }
        goldfantasy.host.render((window.clock += dt));
      }
    }, { n, dt });
    await frames(4, 0.16);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8, 0.16);
    await page.keyboard.press('Escape');
    await frames(40, 0.16);
    await page.mouse.move(1380, 860);
    const info = await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game, t = g.town;
      const m = {
        area: await import('/packages/engine/src/play-area.ts'),
        raids: await import('/packages/engine/src/raid-progression.ts'),
        boss: await import('/packages/engine/src/boss-raids.ts'),
        monsters: await import('/packages/engine/src/town-monsters.ts'),
        events: await import('/packages/engine/src/combat-events.ts'),
      };
      window.m = m;
      m.raids.setInvasionDials({ stream: false });
      // The campaign in steps from here on (as `frame.browser.mjs --day` does): the frost's day, its sky and its snow.
      const exp = await import('/packages/engine/src/experiments.ts');
      exp.setExperiments({ ...exp.experimentDefaults(), steps: true, merge: false });
      t.told.push('round:6');
      t.editHour(11);
      // The snow lies as the capture says (`window.snow`), not as the step lays it.
      const sky = t.weather(), settle = sky.settle.bind(sky);
      window.snow = 0;
      sky.settle = () => settle(window.snow);
      const map = t.world, a = m.area.playArea(map), W = map.width(), open = t.home.open ?? t.grid, camp = map.camp();
      const way = a.entries[a.way >= 0 ? a.way : 0], gate = way.gate, mid = { x: (camp.x + gate.x) / 2, y: (camp.y + gate.y) / 2 };
      let wood = null, best = Infinity;
      for (let cell = 0; cell < a.inside.length; ++cell) {
        const x = cell % W, y = Math.floor(cell / W);
        if (!a.inside[cell] || map.tiles[cell].trees < 2 || !open.walkable({ x: x - 1, y: y - 1 }) || !t.grid.walkable({ x: x + 3.5, y: y + 3.5 })) continue;
        const d = Math.hypot(x - mid.x, y - mid.y);
        if (d < best) { best = d; wood = { x, y }; }
      }
      const o = (await import('/packages/engine/src/odin-identity.ts')).odinOf(t);
      window.odin = o;
      o.position = t.grid.nearestWalkable({ x: wood.x + 3.5, y: wood.y + 3.5 });
      o.path = [];
      t.beasts.length = 0;
      g.paused = false;
      window.wood = wood;
      window.way = a.way >= 0 ? a.way : 0;
      window.gate = gate;
      return { wood, gate };
    });
    const shot = async (name, label) => {
      const file = `${name}-${side}.png`;
      await page.screenshot({ path: resolve(out, file) });
      shots.push({ file, label, side });
    };
    // Read in the same task as the frame is drawn: once the page has shown it, the drawing buffer is cleared.
    const raw = (name) => page.evaluate(() => {
      goldfantasy.host.render((window.clock += 1 / 60));
      const c = goldfantasy.host.world.element, gl = c.getContext('webgl2'), w = c.width, h = c.height, px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return Array.from(px);
    }).then((px) => writeFile(resolve(out, `${name}-${side}.rgba`), Buffer.from(px)));
    // The snow: just short of the snowy look, then over it, frame by frame.
    await page.evaluate(() => { window.snow = 0.25; window.calm = true; });
    await frames(120);
    await shot('snow-0', 'Snow lying, not yet the snowy look');
    await page.evaluate(() => { window.snow = 0.45; });
    for (const [n, at] of [[1, 1], [1, 2], [1, 3], [2, 5], [3, 8], [6, 14], [16, 30]]) {
      await frames(n);
      await shot(`snow-${String(at).padStart(2, '0')}`, `The snowy look, frame ${at}`);
    }
    await page.evaluate(() => { window.snow = 1; });
    await frames(240);
    await shot('settled-snow', 'The snow lying whole, settled');
    await raw('settled-snow');
    await page.evaluate(() => { window.snow = 0; });
    await frames(240);
    await shot('settled-bare', 'The snow gone again, settled');
    await raw('settled-bare');
    await page.evaluate(() => { window.calm = false; });
    // The fade: a boss coming down the way in behind the saddle's peaks; a knot of the horde behind the wood.
    for (const [name, label] of [['fade-boss', 'A boss behind the saddle'], ['fade-knot', 'A knot of the horde behind the wood']]) {
      await page.evaluate((name) => {
        const t = goldfantasy.app.gameSession.game.town, open = t.home.open ?? t.grid;
        t.beasts.length = 0;
        if (name === 'fade-boss') {
          m.boss.sendBoss(t, window.way, 0);
          const b = m.boss.bossAfield(t);
          b.position = open.nearestWalkable({ x: window.gate.x + 1, y: window.gate.y + 1 }); b.path = []; b.home = { ...b.position };
          const o = window.odin;
          o.position = t.grid.nearestWalkable({ x: window.gate.x + 7, y: window.gate.y + 7 }); o.path = [];
        } else {
          m.monsters.sendRanks(t, 0, Array.from({ length: 16 }, () => m.events.MonsterRank.Grunt), true).forEach((b, i) => {
            b.position = open.nearestWalkable({ x: window.wood.x - 1 - (i % 4) * 0.5, y: window.wood.y - 1 - Math.floor(i / 4) * 0.5 });
            b.path = []; b.bornAt = -1; b.home = { ...b.position };
          });
          const o = window.odin;
          o.position = t.grid.nearestWalkable({ x: window.wood.x + 3.5, y: window.wood.y + 3.5 }); o.path = [];
        }
        goldfantasy.app.gameSession.game.paused = false;
      }, name);
      await frames(1);
      await shot(`${name}-0`, `${label}: the first frame`);
      await frames(6);
      await shot(`${name}-1`, '0.1 s');
      await frames(30);
      await shot(`${name}-2`, 'thinned');
    }
    await context.close();
  }
  await writeFile(resolve(out, 'shots.json'), JSON.stringify(shots, null, 2));
} finally {
  await browser?.close();
  for (const s of servers) await s.close();
}
