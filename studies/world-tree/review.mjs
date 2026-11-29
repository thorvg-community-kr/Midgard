// The World Tree and the continent's edges as the player meets them, in the real game (a new tree-born game,
// HUD on). node studies/world-tree/review.mjs [OUT] [SEEDS]: writes captures and survey.json into OUT
// (default artifacts/refactor/opus-yggdrasil/before). Headless Chromium on the real GPU, its own Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, process.argv[2] ?? 'artifacts/refactor/opus-yggdrasil/before');
const seeds = (process.argv[3] ?? '5,11').split(',').map(Number);
// VIEWS=first,start,roots,... keeps only the pictures whose names begin with one of these.
const only = process.env.VIEWS?.split(',');
const wanted = (name) => !only || only.some((prefix) => name.startsWith(prefix));
await mkdir(out, { recursive: true });
const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const survey = {};
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const seed of seeds) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 120000 });
    await page.evaluate(async () => {
      (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
      goldfantasy.host.stop();
      window.clock = Math.max(0, goldfantasy.app.lastFrame || 0);
      window.frames = (n, dt = 0.16) => {
        for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += dt));
      };
      frames(4);
    });
    const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await page.evaluate(() => frames(8));
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      for (let i = 0; i < 600; i++) {
        frames(1);
        const app = goldfantasy.app;
        if (app.current === 'Game' && app.intro === 'None' && !app.arrival) break;
      }
      frames(10);
    });
    const shot = async (name) => {
      if (wanted(name)) await page.screenshot({ path: resolve(out, `s${seed}-${name}.png`) });
    };
    await shot('first-frame');
    // Survey of the map: land, sea, the edge, where the player can walk, and a minimap with the camera's frames.
    const info = await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game,
        town = g.town,
        map = town.map(),
        odin = town.folk[0],
        { project } = await import('/packages/engine/src/geometry.ts'),
        W = await import('/packages/engine/src/world-types.ts'),
        w = map.width(),
        h = map.height(),
        start = { x: odin.position.x, y: odin.position.y },
        giant = map.giant(),
        sea = (x, y) => W.isWater(map.at(x, y).terrain),
        land = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !sea(x, y);
      // Reachable tiles from Odin's start.
      const reach = new Uint8Array(w * h),
        queue = [Math.floor(start.y) * w + Math.floor(start.x)];
      reach[queue[0]] = 1;
      while (queue.length) {
        const n = queue.pop(),
          x = n % w,
          y = (n - x) / w;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, k = ny * w + nx;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || reach[k]) continue;
          if (!town.grid.walkable({ x: nx + 0.5, y: ny + 0.5 })) continue;
          reach[k] = 1;
          queue.push(k);
        }
      }
      let landCount = 0, reachCount = 0, coast = 0, reachCoast = 0, edgeLand = 0;
      let minEdgeReach = 1e9, minEdgeLand = 1e9, minEdgeAt = null;
      const box = { x0: w, y0: h, x1: 0, y1: 0 };
      const terr = new Uint8Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          terr[y * w + x] = map.at(x, y).terrain;
          if (!land(x, y)) continue;
          landCount++;
          box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y);
          const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
          minEdgeLand = Math.min(minEdgeLand, edge);
          if (edge === 0) edgeLand++;
          const isCoast = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h && sea(x + dx, y + dy));
          if (isCoast) coast++;
          if (reach[y * w + x]) {
            reachCount++;
            if (isCoast) reachCoast++;
            if (edge < minEdgeReach) { minEdgeReach = edge; minEdgeAt = { x, y }; }
          }
        }
      // Minimap, iso, 3 px a tile across.
      const s = 3, c = document.createElement('canvas');
      c.width = w * s * 2; c.height = h * s + 40;
      const x2 = c.getContext('2d');
      x2.fillStyle = '#111'; x2.fillRect(0, 0, c.width, c.height);
      const colour = ['#7fa35a', '#9bbf6a', '#3d6b3a', '#4f6f8f', '#8a8478', '#d8c690', '#6a2030', '#5a5550', '#555', '#dfe6ea', '#c8e0ec', '#e05020'];
      const mx = (tx, ty) => (tx - ty) * s + w * s, my = (tx, ty) => ((tx + ty) * s) / 2 + 20;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          x2.fillStyle = colour[terr[y * w + x]] ?? '#f0f';
          if (reach[y * w + x]) x2.globalAlpha = 1; else x2.globalAlpha = W.isWater(terr[y * w + x]) ? 1 : 0.55;
          x2.beginPath();
          x2.moveTo(mx(x, y), my(x, y)); x2.lineTo(mx(x + 1, y), my(x + 1, y)); x2.lineTo(mx(x + 1, y + 1), my(x + 1, y + 1)); x2.lineTo(mx(x, y + 1), my(x, y + 1));
          x2.fill();
        }
      x2.globalAlpha = 1;
      const dot = (p, col, r = 5) => { x2.fillStyle = col; x2.beginPath(); x2.arc(mx(p.x, p.y), my(p.x, p.y), r, 0, 7); x2.fill(); };
      map.dungeons().forEach((d) => dot({ x: d.origin.x + 1, y: d.origin.y + 1 }, d.kind === W.DungeonKind.GiantHall ? '#ccc' : '#222', 4));
      if (giant) dot(giant.center(), '#f4ecd8', 7);
      dot(start, '#ff2a2a', 5);
      // The camera's frames round the start at the widest zoom and at 6 (1200 x 760 view), world px to minimap.
      const frame = (zoom, col) => {
        const p = project(start.x, start.y), hw = 600 / zoom, hh = 380 / zoom;
        x2.strokeStyle = col; x2.lineWidth = 1.5;
        x2.strokeRect((p.x - hw) / 32 * s + w * s, (p.y - 32 - hh) / 32 * s + 20, (2 * hw) / 32 * s, (2 * hh) / 32 * s);
      };
      frame(2.455, '#ffeb3b');
      frame(6, '#ff9800');
      const minimap = c.toDataURL('image/png');
      return {
        size: { w, h },
        start, giant: giant && giant.center(), camera: { x: g.camera.x, y: g.camera.y, zoom: g.camera.zoom },
        landCount, reachCount, coast, reachCoast, edgeLand, minEdgeLand, minEdgeReach, minEdgeAt, box,
        dungeons: map.dungeons().map((d) => ({ kind: W.DungeonKind[d.kind], at: d.origin, name: d.name })),
        volcano: map.volcano()?.center?.(), spring: map.hvergelmir(),
        minimap,
      };
    });
    await writeFile(resolve(out, `s${seed}-minimap.png`), Buffer.from(info.minimap.split(',')[1], 'base64'));
    delete info.minimap;
    survey[seed] = info;
    console.log(seed, JSON.stringify(info));
    // Views: Odin set down at a tile, the game paused, the camera cuts to him.
    await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game,
        town = g.town,
        { project } = await import('/packages/engine/src/geometry.ts'),
        E = { ...(await import('/packages/engine/src/world-types.ts')) };
      g.paused = true;
      // `live` lets the clock run for the frames: the veil eases by the game's own clock.
      window.place = (x, y, zoom, hour, live = false) => {
        const odin = town.folk[0];
        odin.position.x = x; odin.position.y = y;
        odin.path = [];
        g.camera.zoom = zoom;
        const p = project(x, y);
        g.camera.x = p.x; g.camera.y = p.y - 32;
        if (hour !== undefined) town.editHour(hour);
        g.paused = !live;
        frames(12, 0.05);
        g.paused = true;
      };
      window.grow = (leaf, places) => {
        // A tree-born game's leaf is its first tree child (the first-people deed would make it a game of residents).
        const deed = 'odin-first-sprout';
        town.told = town.told.filter((key) => key !== deed);
        if (leaf) town.told.push(deed);
        let n = 0;
        town.map().dungeons().forEach((site, index) => {
          if (site.kind === E.DungeonKind.GiantHall || site.kind === E.DungeonKind.Return) return;
          town.depth[index] = n++ < places ? 3 : 0;
        });
        frames(70, 0.05);
      };
      window.walkableNear = (x, y) => town.grid.nearestWalkable({ x, y });
    });
    const view = async (name, x, y, zoom, hour = 11, live = false) => {
      if (!wanted(name)) return;
      await page.evaluate(([x, y, zoom, hour, live]) => { const p = walkableNear(x, y); place(p.x, p.y, zoom, hour, live); }, [x, y, zoom, hour, live]);
      await shot(name);
    };
    const s = info.start;
    // The tree's foot where it is drawn (`worldTreeFoot`), or the old anchorage on a tree that has none.
    const t = await page.evaluate(async (giant) => {
      const bough = await import('/packages/engine/src/world-tree-bough.ts');
      return bough.worldTreeFoot ? bough.worldTreeFoot(goldfantasy.app.gameSession.game.town.map()) : giant;
    }, info.giant);
    // The opening view once the first tree child is made: the hanging leaf opens.
    if (wanted('start-leaf')) {
      await page.evaluate(() => grow(true, 0));
      await view('start-leaf-z2.455', s.x, s.y, 2.455);
      await page.evaluate(() => grow(false, 0));
    }
    for (const zoom of [2.455, 6, 12]) await view(`start-z${zoom}`, s.x, s.y, zoom);
    await view('start-night', s.x, s.y, 2.455, 1);
    await view('start-dusk', s.x, s.y, 2.455, 19.5);
    // The roots' join: Odin on the beach nearest the tree's foot.
    const beach = await page.evaluate(([gx, gy]) => {
      const town = goldfantasy.app.gameSession.game.town;
      let best = null, d = 1e9;
      for (let y = gy - 20; y < gy + 20; y++)
        for (let x = gx - 20; x < gx + 20; x++) {
          const p = { x: x + 0.5, y: y + 0.5 };
          if (!town.grid.walkable(p)) continue;
          const e = Math.hypot(x - gx, y - gy);
          if (e < d) { d = e; best = p; }
        }
      return best;
    }, [t.x, t.y]);
    survey[seed].beachNearTree = beach;
    for (const zoom of [2.455, 6, 12]) await view(`roots-z${zoom}`, beach.x, beach.y, zoom);
    // Walking along the founding shore round the branch: the walkable coast west of where it rises, below it, east of
    // it, and the shore far to the right under its arc.
    const along = await page.evaluate(async ([gx, gy, sx, sy]) => {
      const town = goldfantasy.app.gameSession.game.town,
        map = town.map(),
        { project } = await import('/packages/engine/src/geometry.ts'),
        base = project(gx, gy),
        coast = [];
      for (let y = Math.floor(gy - 24); y < gy + 24; y++)
        for (let x = Math.floor(gx - 24); x < gx + 24; x++) {
          const p = { x: x + 0.5, y: y + 0.5 };
          if (!town.grid.walkable(p) || !town.grid.sharesLand(p, { x: sx, y: sy })) continue;
          if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => map.at(x + dx, y + dy)?.terrain === 6)) continue;
          const s = project(p.x, p.y);
          coast.push({ ...p, dx: s.x - base.x, dy: s.y - base.y });
        }
      const best = (score) => coast.reduce((a, b) => (score(b) < score(a) ? b : a), coast[0]);
      return {
        west: best((c) => Math.hypot(c.dx + 300, c.dy - 120)),
        south: best((c) => Math.hypot(c.dx, c.dy - 200)),
        east: best((c) => Math.hypot(c.dx - 350, c.dy - 160)),
        right: best((c) => Math.hypot(c.dx - 800, c.dy - 150)),
      };
    }, [t.x, t.y, s.x, s.y]);
    survey[seed].along = along;
    for (const [side, at] of Object.entries(along))
      if (at) for (const zoom of side === 'south' ? [2.455, 6, 12] : [2.455]) await view(`shore-${side}-z${zoom}`, at.x, at.y, zoom);
    // The trunk going up: the camera looks up the trunk from the beach.
    await page.evaluate(([x, y]) => { place(x, y, 2.455); const g = goldfantasy.app.gameSession.game; g.camera.y -= 260; frames(3, 0.05); }, [beach.x, beach.y]);
    await shot('trunk-up');
    // Bough states from the beach.
    for (const [name, leaf, places] of [['bare', false, 0], ['leaf', true, 0], ['four', true, 4], ['eight', true, 8]]) {
      await page.evaluate(([leaf, places]) => grow(leaf, places), [leaf, places]);
      await view(`bough-${name}`, beach.x, beach.y, 2.455);
    }
    await view('bough-eight-night', beach.x, beach.y, 2.455, 1);
    await page.evaluate(() => grow(true, 0));
    // The veil: Odin behind the tree, on land he can walk to from the start (the nearest such spot up the screen).
    const behind = await page.evaluate(async ([sx, sy]) => {
      const town = goldfantasy.app.gameSession.game.town,
        map = town.map(),
        { project } = await import('/packages/engine/src/geometry.ts'),
        { behindWorldTree } = await import('/packages/native-renderer/src/world-tree.ts'),
        { worldTreeFoot } = await import('/packages/engine/src/world-tree-bough.ts'),
        foot = worldTreeFoot(map),
        base = project(foot.x, foot.y);
      let best = null, far = Infinity;
      for (let y = 0; y < map.height(); y++)
        for (let x = 0; x < map.width(); x++) {
          const p = { x: x + 0.5, y: y + 0.5 }, at = project(p.x, p.y);
          if (!behindWorldTree(base, at) || !town.grid.walkable(p) || !town.grid.sharesLand(p, { x: sx, y: sy })) continue;
          const d = base.y - at.y;
          if (d < far) { far = d; best = p; }
        }
      return best;
    }, [s.x, s.y]);
    survey[seed].behind = behind;
    if (behind) {
      await view('veil-z2.455', behind.x, behind.y, 2.455, 11, true);
      await view('veil-z6', behind.x, behind.y, 6, 11, true);
      await view('veil-night', behind.x, behind.y, 2.455, 1, true);
    }
    // The wreath: the piece nearest the start, bare and with its place purified, and the nearest cape.
    const wreath = await page.evaluate(async ([sx, sy]) => {
      const town = goldfantasy.app.gameSession.game.town,
        { wreathPieces } = await import('/packages/native-renderer/src/world-wreath.ts'),
        pieces = wreathPieces(town.map()),
        by = (list) => list.map((p) => ({ p, d: Math.hypot(p.at.x - sx, p.at.y - sy) })).sort((a, b) => a.d - b.d)[0]?.p,
        near = by(pieces),
        cape = by(pieces.filter((p) => p.kind === 'arch')),
        stand = (p) => p && { ...town.grid.nearestWalkable(p.at), gate: p.gate };
      return { near: stand(near), cape: stand(cape), count: pieces.length };
    }, [s.x, s.y]);
    survey[seed].wreath = wreath;
    const sealUpTo = async (gate) => page.evaluate((gate) => {
      // Every place up to and including this one purified, so its coast wears gold.
      const town = goldfantasy.app.gameSession.game.town;
      town.map().dungeons().forEach((site, index) => {
        // Giant halls and a way home are never purified.
        if (site.kind === 4 || site.kind === 5) return;
        town.depth[index] = index <= gate ? 3 : 0;
      });
      frames(4, 0.05);
    }, gate);
    for (const [name, at] of [['near', wreath.near], ['arch', wreath.cape]]) {
      if (!at) continue;
      await sealUpTo(-1);
      await page.evaluate(() => grow(false, 0));
      await view(`wreath-${name}-bare-z2.455`, at.x, at.y, 2.455);
      await view(`wreath-${name}-bare-z6`, at.x, at.y, 6);
      await page.evaluate(() => grow(true, 0));
      await view(`wreath-${name}-green-z2.455`, at.x, at.y, 2.455);
      await sealUpTo(at.gate);
      await view(`wreath-${name}-gold-z2.455`, at.x, at.y, 2.455);
      await view(`wreath-${name}-gold-z12`, at.x, at.y, 12);
      await view(`wreath-${name}-gold-night`, at.x, at.y, 2.455, 1);
      await sealUpTo(-1);
    }
    // Rain and storm over the sea by the branch and by a piece of the wreath: nothing rises from the water.
    if (wanted('weather')) {
      for (const [name, weather] of [['rain', 'Rain'], ['storm', 'Storm']]) {
        await page.evaluate(async (weather) => {
          const { Weather } = await import('/packages/engine/src/climate.ts'),
            town = goldfantasy.app.gameSession.game.town;
          town.weather().force(Weather[weather], 0.95);
          town.changes++;
        }, weather);
        await view(`weather-${name}-branch-z2.455`, beach.x, beach.y, 2.455, 13, true);
        if (wreath.near) await view(`weather-${name}-wreath-z2.455`, wreath.near.x, wreath.near.y, 2.455, 13, true);
      }
      await page.evaluate(async () => {
        const { Weather } = await import('/packages/engine/src/climate.ts');
        goldfantasy.app.gameSession.game.town.weather().force(Weather.Clear, 0);
      });
    }
    // The continent's edges: the reachable tile nearest the map's border, and a coast far from the start.
    const edge = info.minEdgeAt;
    if (edge) {
      await view('edge-z2.455', edge.x + 0.5, edge.y + 0.5, 2.455);
      await view('edge-z6', edge.x + 0.5, edge.y + 0.5, 6);
    }
    const coasts = await page.evaluate(([sx, sy]) => {
      const town = goldfantasy.app.gameSession.game.town, map = town.map(), w = map.width(), h = map.height();
      // One reachable coast tile toward each side of the map (the four tips of the diamond, as seen).
      const pick = {};
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const p = { x: x + 0.5, y: y + 0.5 };
          if (!town.grid.walkable(p) || !town.grid.sharesLand(p, { x: sx, y: sy })) continue;
          const coast = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h && map.at(x + dx, y + dy).terrain === 6);
          if (!coast) continue;
          const sides = { north: -(x + y), south: x + y, east: x - y, west: y - x };
          for (const [k, v] of Object.entries(sides)) if (!pick[k] || v > pick[k].v) pick[k] = { v, x: p.x, y: p.y };
        }
      return pick;
    }, [s.x, s.y]);
    survey[seed].coasts = coasts;
    for (const [side, c] of Object.entries(coasts)) {
      await view(`coast-${side}-z2.455`, c.x, c.y, 2.455, 11, true);
      await view(`coast-${side}-z6`, c.x, c.y, 6, 11, true);
    }
    survey[seed].errors = errors;
    await context.close();
  }
  await writeFile(resolve(out, 'survey.json'), JSON.stringify(survey, null, 1));
} finally {
  await browser?.close().catch(() => {});
  await server.close().catch(() => {});
}
