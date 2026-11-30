// A boss set down beside Odin, drawn by the real renderer, for its look: each boss figure at the usual zoom, its
// slam's mark filling, and Odin's skills going off.
//   node studies/boss/look.browser.mjs <desk|phone> [--out dir]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), device = args[0] ?? 'desk', touch = device === 'phone',
  outAt = args.indexOf('--out'), out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-boss/look');
await mkdir(out, { recursive: true });
const viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const frames = (n) => page.evaluate((n) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const t = (window.shotClock += 1 / 30); if (i >= n - 2) host.render(t); else app.render(host.width, host.height, t); } }, n);
  const live = (seconds) => page.evaluate((seconds) => {
    const { host, app } = goldfantasy, t = app.gameSession.game.town, until = t.time + seconds;
    while (t.time < until) { t.advance(1 / 30); app.render(host.width, host.height, (window.shotClock += 1 / 30)); }
    host.render((window.shotClock += 1 / 30));
  }, seconds);
  await frames(4);
  for (let i = 0; i < 60; i++) {
    const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
    if (r) { await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; }
    await frames(10);
  }
  for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) { await page.keyboard.press('Escape'); await frames(10); }
  await frames(30);
  const stage = (slot, skills) => page.evaluate(async ({ slot, skills }) => {
    const t = goldfantasy.app.gameSession.game.town, TS = (await import('/packages/engine/src/town-state.ts')).TownState;
    const boss = await import('/packages/engine/src/boss-raids.ts'), odin = (await import('/packages/engine/src/odin-identity.ts')).odinOf(t);
    const exp = await import('/packages/engine/src/experiments.ts');
    exp.setExperiments({ bosses: true, odinSkills: true });
    for (const b of t.beasts) b.health = 0;
    t.beasts = [];
    for (const id of skills) t.told.push('perk:odinskill:' + id);
    t.time = TS.startingTime + (5 + 5 * slot) * 60 + 1;
    const m = (await import('/packages/engine/src/town-monsters.ts'));
    // Every boss before this one was sent already.
    for (let k = 0; k <= slot; ++k) { t.time = TS.startingTime + (5 + 5 * k) * 60 + 1; boss.sendBoss(t, 0); if (k < slot) t.beasts = t.beasts.filter((b) => !boss.isBoss(b)); }
    const b = t.beasts.find(boss.isBoss);
    b.position = t.grid.nearestWalkable({ x: odin.position.x + 3.5, y: odin.position.y + 1 });
    b.path = []; b.bornAt = -1;
    // A horde afield elsewhere, as in a real run, so the crowd's drawing is the one used.
    if (window.horde) m.sendRanks(t, 0, Array.from({ length: 80 }, () => 5));
    const crowd = m.sendRanks(t, 0, Array.from({ length: 14 }, () => 5));
    crowd.forEach((c, i) => { c.position = t.grid.nearestWalkable({ x: odin.position.x - 2 + (i % 5) * 0.8, y: odin.position.y - 2.5 - Math.floor(i / 5) * 0.8 }); c.path = []; c.bornAt = -1; });
    return [b.lair, b.level, t.beasts.length];
  }, { slot, skills });
  if (args.includes('--horde')) await page.evaluate(() => (window.horde = true));
  const zoom = args.find((a) => a.startsWith('--zoom='))?.slice(7);
  if (zoom) await page.evaluate((z) => { goldfantasy.app.gameSession.game.zoomGoal = z; }, Number(zoom));
  for (const [slot, name] of [[0, 'fragment'], [1, 'giant']]) {
    console.log(await stage(slot, slot === 0 ? ['spear', 'roots'] : ['call', 'mend']));
    await live(1.0);
    await page.screenshot({ path: resolve(out, `${device}-${name}${args.includes('--horde') ? '-horde' : ''}${zoom ? '-z' + zoom : ''}-near.png`) });
    await live(1.7);
    await page.screenshot({ path: resolve(out, `${device}-${name}-mark.png`) });
    await live(1.2);
    await page.screenshot({ path: resolve(out, `${device}-${name}-after.png`) });
  }
  if (errors.length) console.log(errors.slice(0, 5));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
