// Checks that what is culled by a box is never drawn outside it: every monster, tree child and the volcano, drawn,
// against the box the culling uses (`beastReach`, `sproutReach`, the volcano's registered bounds), over a fight and
// with the camera on the volcano. Prints the worst overrun in world pixels (0 or less is safe).
//   node studies/perf/cull-boxes.browser.mjs
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = resolve('.');
const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: "domcontentloaded" });
  await page.mouse.move(700, 450);
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 180000 });
  await page.evaluate(() => {
    goldfantasy.host.stop();
    window.walkClock = 100;
  });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.walkClock += 0.16)); }, n);
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await frames(28);
  const report = await page.evaluate(async () => {
    const [person, monsters, ranks, events, sprouts, stock, band, rank] = await Promise.all([
      import('/packages/engine/src/person.ts'),
      import('/packages/engine/src/town-monsters.ts'),
      import('/packages/engine/src/monster-ranks.ts'),
      import('/packages/engine/src/combat-events.ts'),
      import('/packages/engine/src/sprouts.ts'),
      import('/packages/engine/src/sprout-gear.ts'),
      import('/packages/engine/src/odin-band.ts'),
      import('/packages/native-renderer/src/monster-rank-look.ts'),
    ]);
    const game = goldfantasy.app.gameSession.game,
      t = game.town,
      r = game.renderer,
      o = t.folk[0],
      R = events.MonsterRank;
    t.summonRaid = () => {};
    const made = [];
    for (let i = 0; i < 40; ++i) made.push(sprouts.makeSprout(t, i % 4, t.grid.nearestWalkable({ x: o.position.x + (i % 8) * 0.5 - 2, y: o.position.y + Math.floor(i / 8) * 0.5 - 1 })));
    stock.dealGear(made, { sword: 20, longbow: 10, 'flint-spear': 10, 'iron-mace': 10, shield: 20, helmet: 20 });
    band.setShare(t, 1);
    const gate = 0, kind = t.world.dungeons()[gate].kind;
    const all = [R.Swarmer, R.Grunt, R.Brute, R.Spitter, R.Guardian];
    for (let i = 0; i < 25; ++i) {
      const m = new person.Monster(t.nextMonster++, gate, t.grid.nearestWalkable({ x: o.position.x + 3 + (i % 5) * 0.6, y: o.position.y + Math.floor(i / 5) * 0.6 }));
      ranks.rankMonster(m, all[i % all.length]);
      m.health = monsters.breedOf(kind).health * 400;
      m.raider = m.angry = true;
      t.beasts.push(m);
    }
    ++t.changes;
    const W = innerWidth, H = innerHeight, worst = { monster: -Infinity, sprout: -Infinity, volcano: -Infinity };
    const over = (b, box) =>
      Math.max(box.x - b.x, box.y - b.y, b.x + b.w - (box.x + box.w), b.y + b.h - (box.y + box.h));
    const world = (b) => {
      const m = r.world.matrix;
      return { x: (b.x - m[2]) / m[0], y: (b.y - m[5]) / m[4], w: b.w / m[0], h: b.h / m[4] };
    };
    const project = (q) => ({ x: (q.x - q.y) * 32, y: (q.x + q.y) * 16 });
    for (let f = 0; f < 600; ++f) {
      game.camera.zoom = 6;
      goldfantasy.host.render((window.walkClock += 1 / 60));
      if (f % 3) continue;
      for (const m of t.beasts) {
        const sprite = r.beasts.get(m.id);
        if (!sprite?.paint.alpha || m.health <= 0) continue;
        const b = r.adapter.renderedBounds(sprite.paint);
        if (!b) continue;
        const tall = rank.monsterHeight(t, m, r), foot = project(m.position),
          box = { x: foot.x - (tall * 1.3 + 12), y: foot.y - (tall * 1.4 + 12), w: 2 * (tall * 1.3 + 12), h: tall * 1.8 + 20 };
        worst.monster = Math.max(worst.monster, over(world(b), box));
      }
      for (const u of t.folk) {
        const sprite = r.sprouts.get(u.id);
        if (!sprite?.paint.alpha) continue;
        const b = r.adapter.renderedBounds(sprite.paint);
        if (!b) continue;
        const foot = project(u.position), box = { x: foot.x - 18, y: foot.y - 36, w: 36, h: 42 };
        worst.sprout = Math.max(worst.sprout, over(world(b), box));
      }
      for (const u of t.folk) if (u.health < 1) u.health = 1;
    }
    // The volcano, synced alone so that its natives hold world pixels, against the box it is culled by.
    const depth = await import('/packages/native-renderer/src/world-depth.ts'),
      painter = await import('/packages/native-renderer/src/volcano-painter.ts'),
      v = t.map().volcano(),
      paint = r.volcanoPaint.paint;
    if (v && paint) {
      r.adapter.sync(paint);
      const b = r.adapter.renderedBounds(paint),
        corners = depth.volcanoFootprint(v).corners().map(project),
        left = Math.min(...corners.map((p) => p.x)) - 240,
        right = Math.max(...corners.map((p) => p.x)) + 240,
        top = Math.min(...corners.map((p) => p.y)) - painter.volcanoHeight - painter.volcanoSmoke - 200,
        bottom = Math.max(...corners.map((p) => p.y)) + 160;
      worst.volcano = over(b, { x: left, y: top, w: right - left, h: bottom - top });
      worst.volcanoSides = { left: left - b.x, top: top - b.y, right: b.x + b.w - right, bottom: b.y + b.h - bottom };
    }
    return worst;
  });
  console.log(JSON.stringify(report));
} finally {
  await browser?.close();
  await server.close();
}
