// Captures of the shore designs of the `arena` experiment in the real app, from real tiles through the real renderer:
// Ymir's brow (brow), the user's proposal (bottom: the
// generated shore, every way but the lowest closed by mountain) and the present shore; the whole play area drawn out
// past the game's widest view, the widest and usual views, a horde walking in, a boss on the field, the World Tree,
// untouched generated land at the same zoom, and the thinning of peaks and trees in front of the fight in strips.
// node studies/arena/natural.browser.mjs [brow|bottom|present ...] [desk|phone|land ...] [scene ...]
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.env.ARENA_SHOTS ?? 'artifacts/refactor/exp-arena/natural/captures');
await mkdir(out, { recursive: true });
const all = { designs: ['brow', 'brow-hills', 'bottom', 'present'], devices: ['desk', 'phone', 'land'] },
  args = process.argv.slice(2),
  pick = (list) => list.filter((d) => !args.some((a) => list.includes(a)) || args.includes(d)),
  designs = pick(all.designs), devices = pick(all.devices),
  wanted = args.filter((a) => ![...all.designs, ...all.devices].includes(a)),
  seed = Number(process.env.ARENA_SEED ?? 5);
const sizes = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 }, land: { width: 844, height: 390 } };
let shots = [];
try { shots = JSON.parse(await readFile(resolve(out, 'shots.json'), 'utf8')); } catch { shots = []; }
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  const port = server.httpServer.address().port;
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const design of designs)
    for (const device of devices) {
      const touch = device !== 'desk', viewport = sizes[device];
      const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
      await context.addInitScript((on) => localStorage.setItem('midgard.experiments', JSON.stringify({ arena: on, bosses: true })), design !== 'present');
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const shot = async (name, label) => {
        if (wanted.length && !wanted.some((w) => name.startsWith(w))) return;
        const file = `${design}-${device}-${name}${seed === 5 ? '' : `-s${seed}`}.png`;
        await page.screenshot({ path: resolve(out, file) });
        shots = shots.filter((s) => s.file !== file);
        shots.push({ file, label, device, design });
        console.log(file);
      };
      await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(async (design) => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
        const brow = await import('/packages/engine/src/brow-shape.ts');
        brow.shoreDesign.mode = design === 'bottom' ? 'bottom' : 'brow';
        brow.browRules.left.range = design === 'brow-hills' ? 'hills' : 'range';
      }, design);
      const frames = (n, step = 0.16) =>
        page.evaluate(({ n, step }) => {
          const { host, app } = goldfantasy;
          for (let i = 0; i < n; i++) {
            const seconds = (window.shotClock += step);
            if (i >= n - 2) host.render(seconds);
            else app.render(host.width, host.height, seconds);
          }
        }, { n, step });
      const press = async (id) => {
        const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
        if (!r) return;
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
        await frames(2);
      };
      await frames(4);
      await press('new-game');
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(30);
      if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
      await page.evaluate(async () => {
        const m = {
          area: await import('/packages/engine/src/play-area.ts'),
          sprouts: await import('/packages/engine/src/sprouts.ts'),
          raids: await import('/packages/engine/src/raid-progression.ts'),
          encounters: await import('/packages/engine/src/town-encounters.ts'),
          boss: await import('/packages/engine/src/boss-raids.ts'),
          monsters: await import('/packages/engine/src/town-monsters.ts'),
          events: await import('/packages/engine/src/combat-events.ts'),
          tree: await import('/packages/engine/src/world-tree-bough.ts'),
          perks: await import('/packages/engine/src/odin-perks.ts'),
          state: await import('/apps/web/src/native/game-app-state.ts'),
        };
        window.m = m;
        const g = () => goldfantasy.app.gameSession.game;
        window.town = () => g().town;
        window.odinTo = (at, open = false) => {
          const t = g().town, o = t.folk[0];
          o.position = (open ? t.home.open ?? t.grid : t.grid).nearestWalkable(at);
          o.path = [];
          o.ordered = false;
        };
        window.zoomTo = (which) => {
          const game = g(), widest = m.state.widestZoom(game),
            z = typeof which === 'number' ? which : which === 'wide' ? widest : widest * Math.pow(m.state.GameAppState.zoomStep, 4);
          game.camera.zoom = z;
          // A drawn-out overview is past the widest zoom the game eases to: it is set and left.
          game.zoomGoal = typeof which === 'number' ? -1 : z;
        };
        window.takeChoices = () => {
          const t = g().town;
          for (let i = 0; i < 40 && m.perks.pendingPerks(t); ++i) if (!m.perks.takeOffered(t, 0)) break;
        };
        // Raiders out of the play area set along the walk from the gate (0) to the start (1).
        window.raidersIn = (e, camp, k0) => {
          const t = g().town, open = t.home.open ?? t.grid;
          for (const b of t.beasts) {
            if (!b.raider || b.health <= 0 || m.area.inPlay(t.world, b.position)) continue;
            const k = k0 - (b.id % 9) * 0.035;
            b.position = open.nearestWalkable({ x: e.gate.x + (camp.x - e.gate.x) * k + Math.sin(b.id) * 2.2, y: e.gate.y + (camp.y - e.gate.y) * k + Math.cos(b.id * 1.7) * 2.2 });
            b.path = [];
          }
        };
        m.raids.setInvasionDials({ stream: false });
      });
      const info = await page.evaluate(() => {
        const t = town(), a = m.area.playArea(t.world), e = a.entries[a.way];
        return { camp: t.world.camp(), gate: e?.gate, mouth: e?.mouth, entry: e, shore: a.shore, box: a.box, W: t.world.width(), H: t.world.height() };
      });
      const settle = async (n = 14) => {
        await page.evaluate(() => takeChoices());
        await frames(n);
        await page.evaluate(() => takeChoices());
        await frames(2);
      };
      const middle = { x: (info.box.left + info.box.right) / 2, y: (info.box.top + info.box.bottom) / 2 };
      // The whole play area, drawn out past the game's widest view.
      await page.evaluate(({ at, z }) => { odinTo(at); zoomTo(z); }, { at: middle, z: touch ? (device === 'phone' ? 0.3 : 0.42) : 0.62 });
      await settle(30);
      await shot('00-overview', 'The whole play area (drawn out past the game\'s widest view)');
      await page.evaluate((info) => { odinTo(info.camp); zoomTo('usual'); }, info);
      await settle(36);
      await shot('05-settlement', 'From the settlement at the usual zoom');
      await page.evaluate(() => zoomTo('wide'));
      await settle(36);
      await shot('05w-settlement', 'From the settlement at the widest view');
      // Untouched generated forest at the same zoom: the nearest stand of five or more forest tiles well out of the play area.
      await page.evaluate((info) => {
        const t = town(), map = t.world, a = m.area.playArea(map), W = map.width();
        let best = null, gap = Infinity;
        for (let cell = 0; cell < a.inside.length; ++cell) {
          const x = cell % W, y = Math.floor(cell / W), d = Math.hypot(x - info.camp.x, y - info.camp.y);
          if (d < 32 || d > gap || map.tiles[cell].terrain !== 2) continue;
          let stand = 0;
          for (let dy = -2; dy <= 2; ++dy) for (let dx = -2; dx <= 2; ++dx) if (map.inside(x + dx, y + dy) && map.at(x + dx, y + dy).terrain === 2) ++stand;
          if (stand >= 14) { best = { x, y }; gap = d; }
        }
        odinTo(best ?? { x: info.camp.x + 4, y: info.camp.y + 34 }, true);
      }, info);
      await settle(30);
      await shot('00b-elsewhere', 'Untouched generated land elsewhere on the map, at the same zoom');
      await page.evaluate((info) => { odinTo(info.camp); zoomTo('usual'); }, info);
      await settle(30);
      await shot('01-start', 'The start, usual zoom');
      // The lake close up, at the usual zoom, from its shore.
      if (design.startsWith('brow')) {
        await page.evaluate(async (info) => {
          const shaping = await import('/packages/engine/src/brow-shaping.ts'), shape = await import('/packages/engine/src/brow-shape.ts'),
            b = shape.browOf(town().world), at = shaping.lakeMiddle(b);
          odinTo(shape.browPoint(b, at.u + 2, at.v + 3));
          zoomTo('usual');
        }, info);
        await settle(36);
        await shot('01l-lake', 'The lake at the lower left, usual zoom');
        await page.evaluate(() => zoomTo('wide'));
        await settle(36);
        await shot('01lw-lake', 'The lake at the lower left, widest view');
        // The heaps of stone above the lake and at the right flank's foot, usual zoom, Odin just below each.
        for (const [name, label, which] of [['12-stone-lake', 'Heaps of stone above the lake', 'lake'], ['13-stone-right', 'Heaps of stone at the right of the range', 'right']]) {
          if (wanted.length && !wanted.some((w) => name.startsWith(w))) continue;
          await page.evaluate(async (which) => {
            const shaping = await import('/packages/engine/src/brow-shaping.ts'), shape = await import('/packages/engine/src/brow-shape.ts'),
              b = shape.browOf(town().world), r = shape.browRules.stone, lake = shaping.lakeMiddle(b),
              at = which === 'lake' ? { u: lake.u + r.lake.du, v: lake.v + r.lake.dv } : { u: shape.rightAt(b, r.right.v) - r.right.in, v: r.right.v };
            odinTo(shape.browPoint(b, at.u, at.v + 3));
            zoomTo('usual');
          }, which);
          await settle(36);
          await shot(name, label);
        }
      }
      await page.evaluate((info) => { odinTo({ x: info.camp.x + (info.gate.x - info.camp.x) * 0.4, y: info.camp.y + (info.gate.y - info.camp.y) * 0.4 }); zoomTo('wide'); }, info);
      await settle(30);
      await shot('02-wide', 'The widest view, Odin between the start and the way in');
      // A horde walking in from the way in toward Odin and a crowd at the start.
      await page.evaluate((info) => {
        const t = town();
        odinTo(info.camp);
        zoomTo('wide');
        for (let i = 0; i < 30; ++i) m.sprouts.makeSprout(t, 0, t.grid.nearestWalkable({ x: info.camp.x + 1 + (i % 6) * 0.6, y: info.camp.y + 1 + Math.floor(i / 6) * 0.6 }), ['worker', 'warrior', 'archer'][i % 3]);
        // Sixty of the horde along the way down from the gate, walking on toward the start.
        const ranks = Array.from({ length: 60 }, (_, i) => (i % 4 ? 1 : 0)), open = t.home.open ?? t.grid;
        m.monsters.sendRanks(t, 0, ranks.map((r) => (r ? m.events.MonsterRank.Swarmer : m.events.MonsterRank.Grunt))).forEach((b, i) => {
          // From seven to eleven tiles from the start toward the gate, so they are in Odin's widest view.
          const d = Math.hypot(info.gate.x - info.camp.x, info.gate.y - info.camp.y) || 1, k = (7 + (i % 12) * 0.35) / d;
          b.position = open.nearestWalkable({ x: info.camp.x + (info.gate.x - info.camp.x) * k + Math.sin(i * 2.1) * 2, y: info.camp.y + (info.gate.y - info.camp.y) * k + Math.cos(i * 1.3) * 2 });
          b.path = [];
          b.bornAt = -1;
        });
      }, info);
      for (let i = 0; i < 2; ++i) await settle(12);
      await shot('03-horde', 'A horde walking in toward the start');
      // What the thinning costs a frame, with this horde in view: frames timed with it on and off by turns.
      if (wanted.includes('cost') && design !== 'present') {
        const cost = await page.evaluate(async () => {
          const experiments = await import('/packages/engine/src/experiments.ts'), { host } = goldfantasy, runs = [];
          const time = (on) => {
            experiments.setExperiments({ arena: on, bosses: true });
            for (let i = 0; i < 20; i++) host.render((window.shotClock += 1 / 60));
            const took = [];
            for (let i = 0; i < 120; i++) { const from = performance.now(); host.render((window.shotClock += 1 / 60)); took.push(performance.now() - from); }
            took.sort((x, y) => x - y);
            return { median: +took[60].toFixed(2), p95: +took[114].toFixed(2) };
          };
          for (let r = 0; r < 3; r++) runs.push({ on: time(true), off: time(false) });
          experiments.setExperiments({ arena: true, bosses: true });
          return runs;
        });
        console.log(`cost ${design}-${device} ${JSON.stringify(cost)}`);
      }
      // A boss on the field, the horde cleared.
      await page.evaluate((info) => {
        const t = town();
        m.raids.setInvasionDials({ stream: false });
        t.beasts.length = 0;
        m.boss.sendBoss(t, m.area.playArea(t.world).way, 0);
        const b = m.boss.bossAfield(t);
        const d = Math.hypot(info.gate.x - info.camp.x, info.gate.y - info.camp.y) || 1, along = (k) => ({ x: info.camp.x + (info.gate.x - info.camp.x) * k / d, y: info.camp.y + (info.gate.y - info.camp.y) * k / d });
        if (b) { b.position = (t.home.open ?? t.grid).nearestWalkable(along(11)); b.path = []; }
        odinTo(along(3));
      }, info);
      for (let i = 0; i < 10; ++i) {
        await settle(6);
        const gap = await page.evaluate(() => { const t = town(), b = m.boss.bossAfield(t), o = t.folk[0]; return b ? Math.hypot(b.position.x - o.position.x, b.position.y - o.position.y) : 0; });
        if (gap < 8) break;
      }
      await shot('04-boss', 'A boss walking down to Odin');
      // A group of the stream coming through the saddle, as it walks in from out of sight.
      if (!wanted.length || wanted.some((w) => '11-saddle'.startsWith(w))) {
        await page.evaluate((info) => {
          const t = town();
          t.beasts.length = 0;
          odinTo({ x: info.gate.x + (info.camp.x - info.gate.x) * 0.35, y: info.gate.y + (info.camp.y - info.gate.y) * 0.35 });
          zoomTo('wide');
          m.raids.setInvasionDials({ stream: true, size: 3 });
          for (let i = 0; i < 3; ++i) m.encounters.sendGroupNow(t);
          m.raids.setInvasionDials({ stream: false });
        }, info);
        for (let i = 0; i < 40; ++i) {
          await frames(4);
          const near = await page.evaluate((info) => town().beasts.filter((b) => b.health > 0 && Math.hypot(b.position.x - info.gate.x, b.position.y - info.gate.y) < 3).length, info);
          if (near >= 8) break;
        }
        await frames(2);
        await shot('11-saddle', 'A group coming through the saddle, widest view');
      }
      // The World Tree from its shore.
      await page.evaluate((info) => { const t = town(); t.beasts.length = 0; odinTo(info.shore ?? info.camp); zoomTo('wide'); }, info);
      await settle(36);
      await shot('06-tree', 'The shore by the World Tree, widest view');
      await page.evaluate(() => zoomTo('usual'));
      await settle(36);
      await shot('06u-tree', 'The shore by the World Tree, usual zoom');
      // The fade, in strips: a boss just behind a tree of the play area's wood, then a knot of the horde just behind a
      // peak of the ridge by the way in; four frames each from the moment they stand there.
      const scenes = await page.evaluate((info) => {
        const t = town(), map = t.world, a = m.area.playArea(map), W = map.width(), open = t.home.open ?? t.grid;
        let tree = null, peak = null, treeGap = Infinity, peakGap = Infinity;
        for (let cell = 0; cell < a.inside.length; ++cell) {
          const x = cell % W, y = Math.floor(cell / W), tile = map.tiles[cell];
          const behind = { x: x - 1, y: y - 1 }, walk = open.walkable({ x: behind.x + 0.5, y: behind.y + 0.5 });
          if (a.inside[cell] && tile.trees >= 2 && walk) {
            const d = Math.hypot(x - info.camp.x, y - info.camp.y);
            if (d < treeGap) { treeGap = d; tree = { x, y }; }
          }
          if (!a.inside[cell] && tile.terrain === 7 && a.near[cell] === 0 && info.gate && open.walkable({ x: x - 1.5, y: y - 1.5 })) {
            const d = Math.hypot(x - info.gate.x, y - info.gate.y);
            if (d < peakGap) { peakGap = d; peak = { x, y }; }
          }
        }
        return { tree, peak };
      }, info);
      for (const [name, place, boss] of [['07-fade-tree', scenes.tree, true], ['08-fade-peak', scenes.peak, false]]) {
        if (design === 'present' || !place || (wanted.length && !wanted.some((w) => name.startsWith(w)))) continue;
        // Stage: the boss (or a knot of the horde) just behind the tree (or peak), Odin a few steps in front; the view
        // settled on him; then the same moment with the thinning off and on.
        const stage = () => page.evaluate(({ place, boss }) => {
          const t = town(), open = t.home.open ?? t.grid, at = { x: place.x - 0.7, y: place.y - 0.7 };
          t.beasts.length = 0;
          const ranks = boss ? [m.events.MonsterRank.Guardian] : Array.from({ length: 10 }, () => m.events.MonsterRank.Grunt);
          m.monsters.sendRanks(t, 0, ranks, true).forEach((b, i) => {
            b.position = open.nearestWalkable({ x: at.x - (i % 4) * 0.5, y: at.y - Math.floor(i / 4) * 0.5 });
            b.path = []; b.bornAt = -1; b.home = { ...b.position };
          });
          odinTo({ x: place.x + 5, y: place.y + 5 });
        }, { place, boss });
        await page.evaluate(() => zoomTo('wide'));
        await stage();
        await frames(30);
        await stage();
        const experiments = (on) => page.evaluate(async (on) => (await import('/packages/engine/src/experiments.ts')).setExperiments({ arena: on, bosses: true }), on);
        await experiments(false);
        await frames(2, 0.001);
        await shot(`${name}-a`, `${boss ? 'A boss behind a tree' : 'A knot of the horde behind the ridge'}: without the thinning`);
        await experiments(true);
        await frames(4, 0.06);
        await shot(`${name}-b`, 'thinning (0.24 s)');
        await frames(6, 0.06);
        await shot(`${name}-d`, 'thinned');
      }
      // The ending's last shot: everyone at the shore by the World Tree, the sea turned blue (with the default design).
      if ((!wanted.length || wanted.some((w) => '09-ending'.startsWith(w))) && design !== 'bottom') {
        await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=${seed}&epilogue=900,4210,9,60`, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
        await page.evaluate(() => {
          goldfantasy.host.stop();
          let clock = 0;
          for (let i = 0; i < 150; i++) goldfantasy.host.render((clock += 0.1));
        });
        await shot('09-ending', "The ending's row on the shore by the World Tree");
      }
      if (errors.length) console.log(`${design}-${device} page errors:`, errors.slice(0, 5));
      await context.close();
    }
  await writeFile(resolve(out, 'shots.json'), JSON.stringify(shots, null, 2));
} finally {
  await browser?.close();
  await server.close();
}
