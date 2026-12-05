// The early bosses' storm call (`boss-storm.ts`, `storm-call-fx.ts`) drawn by the real renderer in a thunderstorm:
// the Fragment of Ymir's single bolt, the Rime giant's chain and its quicker chain in its second phase, Odin walking
// across so the chain chases him; a weather bolt is thrown in beside the Rime giant's for comparison. Frames and GIFs go
// to `--out`; `--phone` shoots one still a scene on an upright phone.
//   node studies/storm-call/capture.browser.mjs [--root DIR] [--out DIR] [--phone] [scene ...]
import { mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  root = resolve(opt('root', '.')),
  out = resolve(opt('out', '/tmp/claude-1000/storm-call/shots')),
  only = args.filter((a, i) => !a.startsWith('--') && !['--root', '--out'].includes(args[i - 1]));
await mkdir(out, { recursive: true });
const phone = args.includes('--phone');
/** [name, boss slot, Odin tiles past the grove, seconds shot, second phase] */
const scenes = [
  ['fragment', 0, 3, 3.2, false],
  ['rime', 1, 3, 4.6, false],
  ['rime-two', 1, 3, 4.4, true],
].filter(([name]) => !only.length || only.includes(name));
const server = await createServer({
  root, configFile: resolve(root, 'vite.config.ts'), cacheDir: '/tmp/claude-1000/storm-call/.vite', logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  const page = await (await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone })).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ steps: true, bosses: true, odinSkills: false, merge: false, kindUpgrades: false })));
  await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const frames = (n) => page.evaluate((n) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const t = (window.shotClock += 1 / 30); if (i >= n - 2) host.render(t); else app.render(host.width, host.height, t); } }, n);
  await frames(4);
  for (let i = 0; i < 60; i++) {
    const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
    if (r) { await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; }
    await frames(10);
  }
  for (let i = 0; i < 120 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) { await page.keyboard.press('Escape'); await frames(10); }
  await frames(30);
  await page.mouse.move(2, 450).catch(() => {});
  if (phone) await page.evaluate(() => { window.phoneShot = true; });
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ stream: false });
    t.beasts = [];
    window.mod = {
      steps: await import('/packages/engine/src/campaign-steps.ts'),
      boss: await import('/packages/engine/src/boss-raids.ts'),
      pat: await import('/packages/engine/src/boss-patterns.ts'),
      geo: await import('/packages/engine/src/geometry.ts'),
      map: await import('/packages/engine/src/world-map.ts'),
      mining: await import('/packages/engine/src/mining.ts'),
      odin: (await import('/packages/engine/src/odin-identity.ts')).odinOf(t),
      gate: await import('/packages/engine/src/gate-progression.ts'),
      wreck: await import('/packages/engine/src/boss-wreck.ts'),
    };
    window.home = { ...mod.odin.position };
    window.step = (seconds) => {
      const { host, app } = goldfantasy, until = t.time + seconds;
      g.paused = false;
      while (t.time < until - 1e-6) {
        mod.odin.health = Math.max(mod.odin.health, 0.95);
        mod.odin.path = [];
        if (window.drift) mod.odin.position = t.grid.nearestWalkable({ x: mod.odin.position.x + drift.x / 60, y: mod.odin.position.y + drift.y / 60 });
        t.advance(1 / 60);
        t.weather().pose(3, 0.8, 0.6);
      }
      app.render(host.width, host.height, (window.shotClock += seconds));
      g.paused = true;
    };
    window.shoot = (p, zoom, w, h) => {
      const c = g.camera, q = mod.geo.project(p.x, p.y);
      for (let i = 0; i < 3; ++i) { c.zoom = zoom; g.zoomGoal = zoom; c.x = q.x; c.y = q.y; goldfantasy.host.render((window.shotClock += 1 / 600)); }
      const sx = (q.x - c.x) * c.zoom + goldfantasy.host.width / 2, sy = (q.y - c.y) * c.zoom + goldfantasy.host.height / 2;
      return { x: Math.max(0, Math.min(goldfantasy.host.width - w, Math.round(sx - w / 2))), y: Math.max(0, Math.min(goldfantasy.host.height - h, Math.round(sy - h * 0.6))), width: w, height: h };
    };
    /** The densest stand of trees (with rocks counted too) between four and twelve tiles of the start. */
    window.grove = (rocks) => {
      const m = t.world, things = (x, y) => m.at(x, y).trees + (rocks && mod.mining.deposit(m, x, y) ? 1.5 : 0);
      let best = null, most = -1;
      for (let y = Math.floor(home.y - 12); y <= home.y + 12; ++y) for (let x = Math.floor(home.x - 12); x <= home.x + 12; ++x) {
        const d = Math.hypot(x - home.x, y - home.y);
        if (d < 4 || d > 12 || !m.inside(x, y)) continue;
        let n = 0;
        for (let dy = -2; dy <= 2; ++dy) for (let dx = -2; dx <= 2; ++dx) if (m.inside(x + dx, y + dy)) n += things(x + dx, y + dy);
        if (n > most) { most = n; best = { x: x + 0.5, y: y + 0.5 }; }
      }
      return best;
    };
  });
  for (const [name, slot, past, seconds, phaseTwo] of scenes) {
    const staged = await page.evaluate(({ slot, past, phaseTwo }) => {
      const t = goldfantasy.app.gameSession.game.town, G = grove(false);
      t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
      const { daysPerStep, firstBossDay, secondBossDay } = mod.steps.stepRules;
      t.told = t.told.filter((e) => !/^round:/.test(e));
      t.told.push('round:' + (Math.floor(slot / 2) * daysPerStep + (slot % 2 ? secondBossDay : firstBossDay)), 'aesir-later:99', 'perk-opening', 'perk:study');
      t.editHour(12);
      const v = { x: home.x - G.x, y: home.y - G.y }, n = Math.hypot(v.x, v.y);
      v.x /= n; v.y /= n;
      mod.odin.position = t.grid.nearestWalkable({ x: G.x + v.x * past, y: G.y + v.y * past }); mod.odin.path = [];
      window.bosses ??= {};
      let b = bosses[slot];
      if (b) { b.health = b.vigor; b.windupUntil = -1; t.beasts.push(b); }
      else { mod.boss.sendBoss(t, mod.gate.beyond, slot); b = bosses[slot] = t.beasts.find(mod.boss.isBoss); }
      b.position = t.grid.nearestWalkable({ x: G.x - v.x * 3, y: G.y - v.y * 3 }); b.path = []; b.bornAt = -1;
      if (phaseTwo) b.health = b.vigor * 0.45;
      // Odin walks across the boss's way at a walk, so the chain chases him.
      window.drift = { x: -v.y * 1.2, y: v.x * 1.2 };
      step(0.05);
      mod.pat.forcePattern(t, b, 'storm');
      const from = t.combatEvents().at(-1)?.serial ?? -1n;
      let begun = null;
      for (let i = 0; i < 900 && !begun; ++i) {
        step(1 / 60);
        begun = t.combatEvents().find((e) => e.serial > from && e.cue === 4 && e.creature === b.id);
      }
      window.t0 = t.time;
      window.lands = [];
      window.focus = { x: (b.position.x + mod.odin.position.x) / 2, y: (b.position.y + mod.odin.position.y) / 2 };
      return { boss: mod.boss.bossName(t, b), begun: !!begun };
    }, { slot, past, phaseTwo });
    console.log(name, staged);
    const fps = 30, w = phone ? 390 : 960, h = phone ? 700 : 600, zoom = phone ? 2 : 2.46;
    for (let i = 0; i <= Math.ceil(seconds * fps); ++i) {
      await page.evaluate(({ offset, env }) => {
        const t = goldfantasy.app.gameSession.game.town;
        step(Math.max(0, window.t0 + offset - t.time));
        // A weather bolt beside the boss's, for the comparison.
        if (env) goldfantasy.app.gameSession.game.renderer.lightning({ reach: 1, at: window.shotClock + 0.002, delay: 0, brightness: 1, across: 0.78, down: 0.62, seed: 77 });
      }, { offset: i / fps, env: name === 'rime' && i === Math.round(1.45 * fps) });
      if (phone && i !== Math.round(1.3 * fps)) continue;
      const clip = await page.evaluate(({ w, h, zoom }) => shoot(window.phoneShot ? mod.odin.position : window.focus, zoom, w, h), { w, h, zoom });
      await page.screenshot({ path: resolve(out, `${name}${phone ? '-phone' : ''}-${String(i).padStart(3, '0')}.png`), clip });
    }
    if (phone) continue;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', resolve(out, `${name}-%03d.png`),
      '-vf', 'scale=720:-1,split[a][b];[a]palettegen[p];[b][p]paletteuse', resolve(out, `${name}.gif`)]);
  }
  if (errors.length) console.log(errors.slice(0, 8));
} finally {
  await browser?.close();
  await server.close();
}
