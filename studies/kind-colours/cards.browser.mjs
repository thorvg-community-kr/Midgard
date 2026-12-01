// The kinds' round tiles beside Odin's arc and level-up cards that show the kinds, in the real game.
//   node studies/kind-colours/cards.browser.mjs <label> [--out dir]
import { mkdir } from 'node:fs/promises';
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
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 }),
    page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 30)); }, n);
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
  await frames(20);
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    const ex = await import('/packages/engine/src/experiments.ts');
    ex.setExperiments({ ...ex.experimentDefaults(), randomBirth: false });
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    window.mods = {
      level: await import('/packages/engine/src/level-up.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      person: await import('/packages/engine/src/person.ts'),
    };
    window.game = g;
    t.told.push('perk:type:warrior', 'perk:type:archer', 'perk:type:mage', 'perk:type:breaker');
    mods.perks.refreshPerks(t);
    window.levelUp = () => {
      const odin = t.folk[0];
      mods.level.gainExperience(t, odin, mods.person.odinLevelNeed(odin.level) - odin.experience);
    };
    // The founding choices out of sight, until an offer of three drawn cards.
    for (let i = 0; i < 16; ++i) {
      window.levelUp();
      const three = mods.perks.perkOffer(t)?.fixed === false;
      if (three) break;
      mods.perks.takeOffered(t, 0);
    }
  });
  await page.mouse.move(viewport.width - 60, viewport.height - 40);
  // Several offers: each one the cards of a fresh level; pictures of the kinds are among them.
  for (let n = 0; n < 4; ++n) {
    // The cards are dealt on the interface's own (wall) clock.
    for (let i = 0; i < 20; ++i) { await page.waitForTimeout(60); await frames(1); }
    await page.screenshot({ path: resolve(out, `${label}-cards-${n}.png`), clip: { x: 220, y: 180, width: 1000, height: 560 } });
    const ids = await page.evaluate(() => { const o = mods.perks.perkOffer(game.town); return o?.cards.map((c) => c.id); });
    console.log('offer', n, ids);
    await page.evaluate(() => { mods.perks.takeOffered(game.town, 1); window.levelUp(); });
  }
  await page.evaluate(() => { const t = game.town; while (mods.perks.pendingPerks(t)) mods.perks.takeOffered(t, 0); });
  await frames(30);
  await page.keyboard.press('q');
  await frames(30);
  await page.screenshot({ path: resolve(out, `${label}-arc.png`), clip: { x: 620, y: 250, width: 420, height: 440 } });
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
