// Experience paid when remains reach Odin, in the real app (the user, 2026-12-01: "rather than accumulating only when
// the corpses are absorbed"): a dozen raiders felled at once by tree children round him; a picture every half second
// with his experience as the engine has it, which rises only as the pieces reach him.
//   node studies/remains/absorb.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-rounds2/remains');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const log = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }), page = await context.newPage();
  page.on('pageerror', (e) => log.push(`page error ${e.message}`));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 60)); }, n);
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
  await frames(30);
  await page.mouse.move(8, 8);
  await page.evaluate(async () => {
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ stream: false });
    const t = goldfantasy.app.gameSession.game.town, o = t.folk[0];
    const sprouts = await import('/packages/engine/src/sprouts.ts'), { Monster } = await import('/packages/engine/src/person.ts');
    t.beasts.length = 0;
    window.kills = [];
    for (let i = 0; i < 12; ++i) {
      const a = (i / 12) * Math.PI * 2, at = t.grid.nearestWalkable({ x: o.position.x + Math.cos(a) * 3.5, y: o.position.y + Math.sin(a) * 2.5 });
      const child = sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, at, 'warrior'), foe = new Monster(t.nextMonster++, 0, at);
      foe.raider = true;
      foe.health = foe.vigor = 2;
      foe.ready = t.clock() + 1000;
      t.beasts.push(foe);
      window.kills.push([foe, child]);
    }
  });
  await frames(20);
  const state = () => page.evaluate(() => { const o = goldfantasy.app.gameSession.game.town.folk[0]; return { level: o.level, experience: o.experience }; });
  // Every raider falls on the same tick.
  await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; for (const [foe, child] of window.kills) t.hurtCreature(foe, 10, child); });
  for (let i = 0; i <= 10; ++i) {
    const st = await state();
    log.push(`t=${(i * 0.5).toFixed(1)} s: Odin level ${st.level}, experience ${st.experience}`);
    await page.screenshot({ path: resolve(out, `absorb-${String(i).padStart(2, '0')}.png`), clip: { x: 420, y: 200, width: 600, height: 500 } });
    for (let k = 0; k < 30; ++k) await page.evaluate(() => { goldfantasy.app.gameSession.game.town.advance(1 / 60); goldfantasy.host.render((window.clock += 1 / 60)); });
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'absorb-log.txt'), log.join('\n') + '\n');
console.log(log.join('\n'));
