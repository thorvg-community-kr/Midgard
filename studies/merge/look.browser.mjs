// How a merged unit's tier reads, in the real app: 160 tree children of every kind, a third of each tier, among 240
// raiders, at the close, usual and widest zoom, for each way of telling a tier: none, the ground ring alone, the dyed
// and larger figure (chosen), and both.
//   node studies/merge/look.browser.mjs [--out dir] [--phone]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-merge/look'),
  phone = args.includes('--phone'),
  viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const variant of ['none', 'aura', 'cloth', 'both']) {
    const context = await browser.newContext({ viewport, hasTouch: phone, deviceScaleFactor: 1 }),
      page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 30)); }, n);
    await frames(4);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    if (phone) await page.touchscreen.tap(start.x + start.w / 2, start.y + start.h / 2);
    else await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await frames(20);
    await page.evaluate(async (variant) => {
      const g = goldfantasy.app.gameSession.game, t = g.town;
      const sprouts = await import('/packages/engine/src/sprouts.ts'),
        perks = await import('/packages/engine/src/odin-perks.ts'),
        types = await import('/packages/engine/src/unit-types.ts'),
        monsters = await import('/packages/engine/src/town-monsters.ts'),
        combat = await import('/packages/engine/src/combat-events.ts'),
        look = await import('/packages/native-renderer/src/world-sprouts.ts'),
        appearance = await import('/packages/native-renderer/src/sprout-appearance.ts'),
        numeric = await import('/packages/engine/src/numeric.ts'),
        band = await import('/packages/engine/src/odin-band.ts'),
        state = await import('/apps/web/src/native/game-app-state.ts');
      (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
      if (variant === 'aura' || variant === 'none') {
        appearance.tierCloth[2] = appearance.tierCloth[3] = undefined;
        look.tierLook.scale[2] = look.tierLook.scale[3] = 1;
      }
      look.tierLook.aura = variant === 'aura' || variant === 'both';
      const odin = t.folk[0], at = odin.position, kinds = ['worker', 'warrior', 'archer', 'mage', 'breaker'];
      for (let i = 0; i < 160; ++i) {
        const a = i * 2.39996, r = 0.9 + 0.36 * Math.sqrt(i);
        const p = sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }), kinds[i % 5]);
        const u = numeric.hash01(5, i, 77);
        p.level = variant === 'none' ? 1 : u < 0.4 ? 1 : u < 0.75 ? 2 : 3;
      }
      perks.refreshPerks(t);
      band.setShare(t, 1);
      band.postBand?.(t);
      const ranks = Array.from({ length: 240 }, (_, i) => (i % 10 === 0 ? combat.MonsterRank.Brute : i % 3 ? combat.MonsterRank.Swarmer : combat.MonsterRank.Grunt));
      const foes = monsters.sendRanks(t, 0, ranks);
      foes.forEach((m, i) => {
        const a = i * 2.39996, r = 6.5 + 0.3 * Math.sqrt(i);
        m.position = (t.home.open ?? t.grid).nearestWalkable({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r });
        m.path = [];
      });
      for (let i = 0; i < 12; ++i) {
        t.advance(0.1);
        for (let k = 0; k < 40 && perks.pendingPerks(t); ++k) if (!perks.takeOffered(t, 0)) break;
      }
      g.paused = true;
      window.zoomTo = (which) => {
        const widest = state.widestZoom(g),
          z = which === 'wide' ? widest : which === 'close' ? 4.5 : widest * Math.pow(state.GameAppState.zoomStep, 4);
        g.camera.zoom = z;
        g.zoomGoal = z;
      };
    }, variant);
    for (const zoom of ['close', 'usual', 'wide']) {
      await page.evaluate((z) => zoomTo(z), zoom);
      await frames(16);
      await page.screenshot({ path: resolve(out, `${phone ? 'phone' : 'desk'}-${variant}-${zoom}.png`) });
    }
    console.log('done', variant);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
