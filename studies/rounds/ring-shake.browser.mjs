// The selection ring under one tree child, frame by frame in the real app: where the ring is against where the figure
// is drawn, for one standing, one walking and one at work, on the desk and the phone (the user, 2026-12-01: "on an
// individual selection the yellow circle shakes").
//   node studies/rounds/ring-shake.browser.mjs
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of ['desk', 'phone']) {
    const touch = device === 'phone',
      context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: touch, isMobile: touch }),
      page = await context.newPage();
    await context.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ rounds: true, merge: false, randomBirth: false, mashing: false })));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = Math.max(0, goldfantasy.app.lastFrame || 0); });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.app.render(goldfantasy.host.width, goldfantasy.host.height, (window.clock += 1 / 60)); }, n);
    const clickMenu = () => page.evaluate(() => { const c = goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game'); return c?.bounds; });
    await frames(4);
    for (let i = 0; i < 60; i++) { const r = await clickMenu(); if (r) { touch ? await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2) : await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; } await frames(10); }
    for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) { await page.keyboard.press('Escape'); await frames(10); }
    await frames(30);
    const result = await page.evaluate(async () => {
      const g = goldfantasy.app.gameSession.game, t = g.town;
      const sprouts = await import('/packages/engine/src/sprouts.ts'), geo = await import('/packages/engine/src/geometry.ts'),
        rounds = await import('/packages/engine/src/raid-rounds.ts'), odin = (await import('/packages/engine/src/odin-player.ts')).odinOf(t),
        sel = await import('/apps/web/src/native/unit-select.ts'), motion = await import('/apps/web/src/native/presented-motion.ts'),
        { project } = await import('/packages/engine/src/geometry.ts');
      const kids = [0, 1, 2].map((i) => sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable(geo.point(odin.position.x + 2 + i, odin.position.y + 1)), 'worker'));
      // Day 1 begun so the workers work; one is walked across the field.
      rounds.beginDay(t);
      const out = {};
      for (const [name, p] of [['standing', kids[0]], ['walking', kids[1]], ['working', kids[2]]]) {
        sel.selectOne(t, p.id, false);
        if (name === 'standing') { p.autoMode = false; t.orderStop([p.id]); }
        if (name === 'walking') { p.autoMode = false; t.orderMove([p.id], t.grid.nearestWalkable(geo.point(p.position.x + 6, p.position.y + 3))); }
        const layer = g.renderer.combatGround, rows = [];
        for (let i = 0; i < 90; ++i) {
          goldfantasy.app.render(goldfantasy.host.width, goldfantasy.host.height, (window.clock += 1 / 60));
          const root = layer.children.find((c) => c.children?.length >= 6), placed = root?.children[1];
          const ring = placed?.children.find((n) => n.matrix && n.alpha === 255 && n.matrix[2] !== 0);
          // Where the figure was drawn this frame: the tick position, interpolated as the frame drew it.
          const a = project(p.position.x, p.position.y);
          rows.push({ ring: ring ? [ring.matrix[2], ring.matrix[5]] : null, unit: [a.x, a.y] });
        }
        let worst = 0, still = 0;
        for (let i = 1; i < rows.length; ++i) {
          if (!rows[i].ring || !rows[i - 1].ring) continue;
          const moved = Math.hypot(rows[i].ring[0] - rows[i - 1].ring[0], rows[i].ring[1] - rows[i - 1].ring[1]);
          const unitMoved = Math.hypot(rows[i].unit[0] - rows[i - 1].unit[0], rows[i].unit[1] - rows[i - 1].unit[1]);
          worst = Math.max(worst, Math.abs(moved - unitMoved));
          still = Math.max(still, moved);
        }
        out[name] = { rings: rows.filter((r) => r.ring).length, worstStepMismatchPx: +worst.toFixed(2), largestRingStepPx: +still.toFixed(2) };
      }
      return out;
    });
    console.log(device, JSON.stringify(result));
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
