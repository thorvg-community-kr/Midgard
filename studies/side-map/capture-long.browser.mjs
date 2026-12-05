// Map 3, the long shore (`longMap`, `?map=3`), in the real app on a desktop: the start at night, the widest view, Odin
// at the band's left end and at its right end under the World Tree, then a formation drawn top to bottom across the band
// with a row of tents staked behind the pass, the horde running in along the band at dawn and the fight at the line.
// Runs are seed:day[:map[:WxH]], Map 3 at 1440x900 unless given (Map 4, the stage, takes its ends and lines from its own
// rules); every widest view also samples which screen rows down its middle column are walkable play area.
//   node studies/side-map/capture-long.browser.mjs [--out dir] [--runs 5:2,11:2,5:5,5:2:4,5:2:4:1280x720] [--frames] [--walk]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name) => { const at = process.argv.indexOf(`--${name}`); return at >= 0 ? process.argv[at + 1] : undefined; },
  out = resolve(arg('out') ?? '/tmp/claude-1000/s/555682106192/scratchpad/map3/shots'),
  runs = (arg('runs') ?? '5:2,11:2,5:5').split(',').map((r) => r.split(':')),
  timing = process.argv.includes('--frames');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-map3'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const errors = [], notes = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const [seed, day, map = '3', size = '1440x900'] of runs) {
    const [width, height] = size.split('x').map(Number),
      page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })).newPage(),
      tag = `map${map}-${seed}-day${day}${size === '1440x900' ? '' : `-${size}`}`;
    page.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}&day=${day}&map=${map}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 0; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
    // An offer that waits (the Æsir after a boss) is put by, so it never stands over the view.
    const shot = async (name) => {
      if (await click('perk-cards/later')) await frames(20);
      await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) });
      // Down the middle column: the share of rows that are walkable play area, and what lies above and below them.
      notes.push(`${tag}-${name}: ${await page.evaluate(() => {
        const g = game(), t = g.town, area = mod.area.playArea(t.world), rows = [];
        for (let sy = 0; sy < g.viewHeight; sy += 4) {
          const w = g.camera.toWorld({ x: g.viewWidth / 2, y: sy }, g.viewWidth, g.viewHeight), at = mod.geo.unproject(w.x, w.y),
            x = Math.floor(at.x), y = Math.floor(at.y), tile = t.world.inside(x, y) ? t.world.at(x, y) : undefined;
          rows.push(area.inside[y * area.width + x] ? 'P' : !tile ? '.' : mod.types.isWater(tile.terrain) ? 'w' : tile.terrain === mod.types.Terrain.Mountain ? 'm' : tile.trees ? 't' : 'g');
        }
        const play = rows.filter((r) => r === 'P').length, first = rows.indexOf('P'), last = rows.lastIndexOf('P');
        return `zoom ${g.camera.zoom.toFixed(2)} play ${(play / rows.length * 100).toFixed(0)}% from ${(first / rows.length * 100).toFixed(0)}% to ${((last + 1) / rows.length * 100).toFixed(0)}%; above ${rows.slice(0, Math.max(0, first)).join('')} below ${rows.slice(last + 1).join('')}`;
      })}`);
    };
    const click = async (id) => {
      const r = await page.evaluate((id) => goldfantasy.app.overlay?.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
      if (!r) return false;
      await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
      return true;
    };
    await frames(4);
    for (let i = 0; i < 60 && !(await click('new-game')); i++) await frames(10);
    for (let i = 0; i < 160 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) {
      await page.keyboard.press('Escape');
      await frames(10);
    }
    await page.evaluate(async () => {
      window.mod = {
        rounds: await import('/packages/engine/src/raid-rounds.ts'), odin: await import('/packages/engine/src/odin-identity.ts'),
        state: await import('/apps/web/src/native/game-app-state.ts'), perks: await import('/packages/engine/src/odin-perks.ts'),
        area: await import('/packages/engine/src/play-area.ts'), brow: await import('/packages/engine/src/brow-shape.ts'),
        paint: await import('/packages/engine/src/formation-paint.ts'), geo: await import('/packages/engine/src/geometry.ts'),
        types: await import('/packages/engine/src/world-types.ts'), aesir: await import('/packages/engine/src/aesir.ts'), catalog: await import('/packages/engine/src/building-catalog.ts'),
      };
      window.game = () => goldfantasy.app.gameSession.game;
      window.settle = () => { const t = game().town; mod.aesir.deferAesir(t); for (let n = 0; n < 40; ++n) { const offer = mod.perks.perkOffer(t); if (!offer?.cards?.length || !mod.perks.choosePerk(t, offer.cards[0].id)) break; } };
      window.zoom = (z) => { const g = game(); g.camera.zoom = z; g.zoomGoal = z; };
      window.at = (u, v) => { const t = game().town; return mod.brow.browPoint(mod.brow.browOf(t.world), u, v); };
      window.rules = () => mod.brow.longRulesOf(mod.brow.browOf(game().town.world));
      window.stand = (u, v) => { const t = game().town, o = mod.odin.odinOf(t); o.position = t.grid.nearestWalkable(at(u, v)); o.path = []; };
    });
    await frames(90);
    if (process.argv.includes('--walk')) {
      // Odin stepped along the whole lane at the widest view, the camera scrolling after him, for a strip or a GIF.
      await page.evaluate(() => zoom(mod.state.widestZoom(game())));
      for (let i = 0; i <= 80; ++i) {
        await page.evaluate((k) => { const l = rules(); stand(l.left + 3 + (l.right - l.left - 6) * k, 0.15 * (l.bottom - l.top) * Math.sin(k * 9)); }, i / 80);
        await frames(12);
        await page.screenshot({ path: resolve(out, `${tag}-walk-${String(i).padStart(2, '0')}.png`) });
      }
      await page.close();
      continue;
    }
    await shot('night');
    const widest = await page.evaluate(() => { const z = mod.state.widestZoom(game()); zoom(z); return z; });
    await frames(40);
    await shot('widest');
    notes.push(`${tag}: brow ${JSON.stringify(await page.evaluate(() => ({ long: !!mod.brow.browOf(game().town.world)?.long, frame: mod.area.playArea(game().town.world).frame, zoom: game().camera.zoom })))}`);
    if (day === '2') {
      for (const [name, u, v] of [['left-end', 5, 0], ['left-end-low', 7, 0.6], ['mid', 0.5, 0], ['right-end', -4, 0], ['right-end-high', -4, -0.4]]) {
        // Measured in from the band's ends (a share of its depth for `v`) so both maps are framed alike.
        await page.evaluate(([u, v]) => { const l = rules(), d = l.bottom - l.top; stand(u === 0.5 ? (l.left + l.right) / 2 : u > 0 ? l.left + u : l.right + u, v * d); }, [u, v]);
        await frames(120);
        await shot(name);
      }
      await page.evaluate(() => stand(0, 0));
      await frames(120);
    }
    // A line drawn top to bottom across the band between the start and the pass, and a row of tents staked out in front of it.
    const staked = await page.evaluate(() => {
      const t = game().town, l = rules(), s = l.left / -51, d = l.bottom - l.top,
        line = (u) => Array.from({ length: 15 }, (_, k) => at(u, l.top + 0.5 + k * (d - 1) / 14));
      mod.paint.addStroke(t, 'warrior', line(-22 * s));
      mod.paint.addStroke(t, 'archer', line(-19.5 * s));
      mod.paint.addStroke(t, 'mage', line(-19.5 * s));
      let n = 0;
      for (const v of [-0.33, -0.11, 0.11, 0.33]) {
        const { spot, check } = t.buildingSite(mod.catalog.Structure.Tent, at(-32 * s, v * d), 0);
        if (check.ok && t.place(mod.catalog.Structure.Tent, spot.center, spot.angle)) ++n;
      }
      return n;
    });
    notes.push(`${tag}: ${staked} tents staked across the band`);
    // Through the night quickly, to a little before dawn, then to the horde coming through the pass, Odin out by the tents.
    const run = (seconds) => page.evaluate((seconds) => {
      const t = game().town, o = mod.odin.odinOf(t);
      for (let k = 0; k < seconds * 60; ++k) { if (o) o.health = 1; t.advance(1 / 60); settle(); }
    }, seconds);
    await page.evaluate(() => {
      const t = game().town, o = mod.odin.odinOf(t);
      for (let k = 0; k < 20000; ++k) {
        const r = mod.rounds.roundOutlook(t);
        if (r && r.phase === 'night' && r.wait < 1.5) break;
        if (o) o.health = 1;
        t.advance(1 / 60);
        settle();
      }
    });
    // The horde pouring through the pass, Odin a little inside it.
    await page.evaluate(() => stand(rules().left * 0.8, 0));
    await run(9);
    await page.evaluate((w) => zoom(w), widest);
    await frames(30);
    for (let i = 0; i < 14; ++i) {
      await page.evaluate(() => { settle(); const o = mod.odin.odinOf(game().town); if (o) o.health = 1; });
      await frames(30);
      await shot(`rush-${String(i).padStart(2, '0')}`);
    }
    // Odin behind the line drawn across the band, as the horde comes on along it and meets the line.
    await page.evaluate(() => stand(rules().left * 18 / 51, 0));
    await run(10);
    await frames(30);
    for (let i = 0; i < 32; ++i) {
      await page.evaluate(() => { settle(); const o = mod.odin.odinOf(game().town); if (o) o.health = 1; });
      await frames(30);
      await shot(`line-${String(i).padStart(2, '0')}`);
    }
    await frames(300);
    await page.evaluate(() => settle());
    await frames(20);
    await shot('fight');
    // The World Tree's shore at the right end by day.
    await page.evaluate(() => stand(rules().right - 5, 0.5));
    await frames(150);
    await shot('right-end-day');
    // Drawn back past the game's widest view, to see the whole right end.
    await page.evaluate(() => zoom(1.1));
    await frames(60);
    await shot('right-end-far');
    if (timing) {
      const ms = await page.evaluate(() => {
        const o = mod.odin.odinOf(game().town), times = [];
        for (let i = 0; i < 300; ++i) {
          if (i % 30 === 0) settle();
          if (o) o.health = 1;
          const t0 = performance.now();
          goldfantasy.host.render((window.clock += 1 / 60));
          times.push(performance.now() - t0);
        }
        times.sort((a, b) => a - b);
        return { median: times[150], p95: times[285], raiders: game().town.beasts.filter((m) => m.raider && m.health > 0).length };
      });
      notes.push(`${tag}: frame ${JSON.stringify(ms)}`);
    }
    notes.push(`${tag}: ${JSON.stringify(await page.evaluate(() => {
      const t = game().town;
      return { phase: mod.rounds.roundOutlook(t)?.phase, raiders: t.beasts.filter((m) => m.raider && m.health > 0).length,
        tents: t.placed.filter((b) => b.kind === mod.catalog.Structure.Tent).map((b) => Math.round(b.health * 100) / 100) };
    }))}`);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'notes.txt'), notes.join('\n') + `\n${errors.length} errors\n${errors.slice(0, 5).join('\n')}\n`);
console.log(notes.join('\n'));
console.log(`${errors.length} errors`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
