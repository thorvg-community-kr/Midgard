// Map 2 (`sideMap`, `?map=2`) in the real app: the start at night, the widest view, the horde running in from the left as
// the day begins and the fight at the line, on a desktop and a phone, seeds 5 and 11; and one Map 1 still for orientation.
//   node studies/side-map/capture.browser.mjs [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : '/tmp/claude-1000/s/555682106192/scratchpad/side-map');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-sidemap'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const errors = [], notes = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const views = {
    desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  };
  const runs = [[2, 5, 'desk'], [2, 5, 'phone'], [2, 11, 'desk'], [2, 11, 'phone'], [1, 5, 'desk']];
  for (const [map, seed, viewName] of runs) {
    const page = await (await browser.newContext(views[viewName])).newPage(), tag = `map${map}-${seed}-${viewName}`;
    page.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}&day=2&map=${map}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 0; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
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
      window.mod = { rounds: await import('/packages/engine/src/raid-rounds.ts'), odin: await import('/packages/engine/src/odin-identity.ts'), state: await import('/apps/web/src/native/game-app-state.ts'), perks: await import('/packages/engine/src/odin-perks.ts'), area: await import('/packages/engine/src/play-area.ts') };
      window.game = () => goldfantasy.app.gameSession.game;
      // Choices are taken as they come so no card stands over the view.
      window.settle = () => { const t = game().town; for (let n = 0; n < 40; ++n) { const offer = mod.perks.perkOffer(t); if (!offer?.cards?.length || !mod.perks.choosePerk(t, offer.cards[0].id)) break; } };
      window.zoom = (z) => { const g = game(); g.camera.zoom = z; g.zoomGoal = z; };
    });
    await frames(90);
    await page.screenshot({ path: resolve(out, `${tag}-night.png`) });
    const widest = await page.evaluate(() => { const g = game(); const z = mod.state.widestZoom(g); zoom(z); return z; });
    await frames(40);
    await page.screenshot({ path: resolve(out, `${tag}-widest.png`) });
    if (map === 1) { await page.close(); continue; }
    // Odin stands a third of the way out along the lane toward the gate, so the view looks down it.
    await page.evaluate(() => {
      const t = game().town, o = mod.odin.odinOf(t), a = mod.area.playArea(t.world), gate = a.entries[a.way].gate, c = t.world.camp();
      o.position = t.grid.nearestWalkable({ x: c.x + (gate.x - c.x) * 0.35, y: c.y + (gate.y - c.y) * 0.35 });
      o.path = [];
    });
    await frames(60);
    await page.screenshot({ path: resolve(out, `${tag}-lane.png`) });
    // Through the night quickly, to a little before dawn, at a middle zoom.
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
    await page.evaluate((w) => zoom(w), widest);
    await frames(30);
    for (let i = 0; i < 24; ++i) {
      await page.evaluate(() => { settle(); const o = mod.odin.odinOf(game().town); if (o) o.health = 1; });
      await frames(45);
      await page.screenshot({ path: resolve(out, `${tag}-rush-${String(i).padStart(2, '0')}.png`) });
    }
    await frames(360);
    await page.evaluate(() => settle());
    await frames(20);
    await page.screenshot({ path: resolve(out, `${tag}-fight.png`) });
    notes.push(`${tag}: ${JSON.stringify(await page.evaluate(() => ({ phase: mod.rounds.roundOutlook(game().town)?.phase, raiders: game().town.beasts.filter((m) => m.raider && m.health > 0).length })))}`);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
console.log(notes.join('\n'));
console.log(`${errors.length} errors`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
