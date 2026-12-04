// Plays the real app headless through the real frame path (host.render on a simulated clock) and reports stalls: the
// world's clock standing for 3 s of frames while no level card is open, a frame over 1 s of wall time, page errors.
//   node studies/freeze/soak.browser.mjs [--day 2] [--seed 5] [--minutes 6] [--speed 4] [--port 0]
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  day = Number(opt('day', 2)), seed = Number(opt('seed', 5)), minutes = Number(opt('minutes', 6)), tabs = Number(opt('speed', 4));
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-freeze'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}${day > 1 ? `&day=${day}` : ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 0; });
  const frames = (n) => page.evaluate((n) => {
    let worst = 0;
    for (let i = 0; i < n; i++) { const a = performance.now(); goldfantasy.host.render((window.clock += 1 / 60)); worst = Math.max(worst, performance.now() - a); }
    return worst;
  }, n);
  const click = async (id) => {
    const r = await page.evaluate((id) => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === id)?.bounds, id);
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
    window.mod = { hud: await import('/apps/web/src/native/odin-perk-hud.ts'), rounds: await import('/packages/engine/src/raid-rounds.ts'), odin: await import('/packages/engine/src/odin-identity.ts'), perks: await import('/packages/engine/src/odin-perks.ts') };
    window.state = () => {
      const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t);
      if (o) o.health = Math.max(o.health, 0.6);
      const r = mod.rounds.roundOutlook(t);
      return { time: t.time, cards: mod.hud.perkCardsOpen(g), pending: mod.perks.pendingPerks(t), paused: g.paused, speed: g.gameSpeed(), phase: r?.phase, round: r?.round, ending: !!g.ending, modal: g.context.inModal(), odin: o && { ...o.position } };
    };
  });
  for (let i = 0; i < tabs; i++) await page.keyboard.press('Tab');
  let last = await page.evaluate(() => state()), still = 0, played = 0;
  const report = [];
  for (let chunk = 0; played < minutes * 60; chunk++) {
    const wall = Date.now(), worst = await frames(30), s = await page.evaluate(() => state());
    played += 0.5;
    if (worst > 1000 || Date.now() - wall > 5000) report.push(`slow chunk at ${played}s: worst frame ${worst.toFixed(0)} ms`);
    if (s.cards) await page.keyboard.press('1');
    else if (chunk % 4 === 0) await page.keyboard.press('Shift');
    if (chunk % 7 === 0) { await page.keyboard.down(['KeyA', 'KeyD', 'KeyW', 'KeyS'][chunk % 4]); await frames(10); await page.keyboard.up(['KeyA', 'KeyD', 'KeyW', 'KeyS'][chunk % 4]); }
    still = s.time === last.time && !s.cards && !s.ending ? still + 0.5 : 0;
    if (still === 3) report.push(`STALL at ${played}s: ${JSON.stringify(s)}`);
    if (chunk % 40 === 0) console.log(played, JSON.stringify(s));
    last = s;
    if (errors.length > 20) break;
  }
  console.log(report.join('\n') || 'no stall');
  console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].slice(0, 10).join('\n---\n') : 'no errors');
} finally {
  await browser?.close();
  await server.close();
}
