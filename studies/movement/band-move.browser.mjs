// The band walked with Odin in pictures: a band of 12 and of 40 through a set-out, a turn, a reversal and a stop at
// zoom 2.46, in the real renderer. Run from the repository root: node studies/movement/band-move.browser.mjs <label>
// Writes artifacts/refactor/opus-bandmove/<label>-<count>.webp (animated) and <label>-<count>-strip.png.
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const label = process.argv[2] ?? 'after';
const out = resolve('artifacts/refactor/opus-bandmove');
const frameDir = resolve(out, 'frames', label);
await rm(frameDir, { recursive: true, force: true });
await mkdir(frameDir, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;

const install = async () => {
  const [geometry, player, sprouts, band, raids] = await Promise.all([
    import('/packages/engine/src/geometry.ts'),
    import('/packages/engine/src/odin-player.ts'),
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/raid-progression.ts'),
  ]);
  const game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  const c = (window.cap = {
    stage(count) {
      const t = town(),
        camp = t.world.camp();
      raids.setInvasionDials({ stream: false });
      t.beasts = t.beasts.filter((b) => !b.raider);
      t.reveal(camp.x, camp.y, 40);
      // Open ground near the shore's camp spot.
      let best = null,
        bestGap = Infinity;
      for (let y = 4; y < t.world.height() - 4; ++y)
        for (let x = 4; x < t.world.width() - 4; ++x) {
          const at = { x: x + 0.5, y: y + 0.5 },
            gap = Math.hypot(at.x - camp.x, at.y - camp.y);
          if (gap >= bestGap || gap < 6) continue;
          let open = true;
          for (let dy = -8; dy <= 8 && open; ++dy)
            for (let dx = -8; dx <= 8 && open; ++dx) {
              const q = { x: at.x + dx, y: at.y + dy };
              if (!t.grid.walkable(q) || !t.grid.clear(at, q, Infinity, true)) open = false;
            }
          if (open) (best = at), (bestGap = gap);
        }
      const o = odin();
      o.position = best;
      o.path = [];
      const kinds = ['warrior', 'warrior', 'archer', 'mage', 'breaker', 'worker'];
      for (let i = 0; i < count; ++i) {
        const angle = i * 2.399963,
          r = 0.8 + 0.4 * Math.sqrt(i);
        sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, t.grid.nearestWalkable({ x: best.x + Math.cos(angle) * r, y: best.y + Math.sin(angle) * r * 0.8 }), kinds[i % kinds.length]);
      }
      band.setShare(t, 1);
      ++t.changes;
    },
    /** Ticks of the world, each drawn: the view stays on Odin. */
    run(ticks, way) {
      const t = town();
      for (let i = 0; i < ticks; ++i) {
        if (game().paused) game().paused = false;
        if (way) player.steerOdin(t, geometry.unproject(way.x, way.y));
        else player.steerOdin(t, { x: 0, y: 0 }, false);
        t.advance(1 / 60);
        goldfantasy.app.render(game().viewWidth, game().viewHeight, (window.capClock += 1 / 60));
      }
      c.settle();
    },
    settle() {
      const g = game(),
        at = geometry.project(odin().position.x, odin().position.y);
      g.camera.zoom = 2.46;
      g.zoomGoal = -1;
      g.camera.x = at.x;
      g.camera.y = at.y - 12;
      g.renderer.invalidatePresentation?.();
      goldfantasy.host.render((window.capClock += 0.0001));
    },
  });
};

try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const count of [12, 40]) {
    const viewport = { width: 1200, height: 760 };
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    try {
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.capClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.capClock += 0.16)); }, n);
      await frames(4);
      await page.evaluate(async () => (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false));
      const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
      await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(28);
      await page.mouse.move(1190, 10);
      await page.evaluate(install);
      await page.evaluate((n) => cap.stage(n), count);
      // The band bunches round Odin, then the walk: right, up (a turn), down (a reversal), and a stop.
      await page.evaluate(() => cap.run(240, null));
      const legs = [
        [{ x: 1, y: 0 }, 150],
        [{ x: 0, y: -1 }, 150],
        [{ x: 0, y: 1 }, 150],
        [null, 180],
      ];
      let n = 0;
      const clip = { x: 600 - 380, y: 380 - 300, width: 760, height: 560 };
      for (const [way, ticks] of legs)
        for (let done = 0; done < ticks; done += 10) {
          await page.evaluate(([w, k]) => cap.run(k, w), [way, 10]);
          await page.screenshot({ path: resolve(frameDir, `${count}-${String(n++).padStart(3, '0')}.png`), clip });
        }
      console.log(label, count, 'frames', n);
    } finally {
      await context.close();
    }
    const input = resolve(frameDir, `${count}-%03d.png`);
    // Six frames a second of game time is shown at a quarter speed slower than life: 10 ticks a frame, 6 frames a second.
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '6', '-i', input, '-vf', 'scale=570:-1', '-c:v', 'libwebp_anim', '-loop', '0', '-q:v', '70', resolve(out, `${label}-${count}.webp`)]);
    // The strip: every third frame (half a second apart), eight across.
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '6', '-i', input, '-vf', "select='not(mod(n\\,3))',scale=285:-1,tile=8x3:padding=4:color=white", '-frames:v', '1', resolve(out, `${label}-${count}-strip.png`)]);
  }
} finally {
  await browser?.close();
  await server.close();
}
