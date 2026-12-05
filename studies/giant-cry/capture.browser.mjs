// A giant boss's war cry (`giant-cry.ts`, `giant-cry-look.ts`, `cry-gust.ts`) drawn by the real renderer: the frost giant
// lord and the fire giant captain staged in a grove near the start with a line of tree children before them; the cry is
// forced (`forceCry`), its wave runs out, the trees bend away and the line is thrown back. Frames go to `--out` (24 a
// second), a GIF and a frame strip for each.
//   node studies/giant-cry/capture.browser.mjs [--root DIR] [--out DIR] [lord|captain]
import { mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  root = resolve(opt('root', '.')),
  out = resolve(opt('out', '/tmp/claude-1000/giant-cry/shots')),
  only = args.filter((a, i) => !a.startsWith('--') && !['--root', '--out'].includes(args[i - 1]));
await mkdir(out, { recursive: true });
/** [name, boss slot] */
const scenes = [
  ['lord', 2],
  ['captain', 4],
].filter(([name]) => !only.length || only.includes(name));
const server = await createServer({
  root, configFile: resolve(root, 'vite.config.ts'), cacheDir: '/tmp/claude-1000/giant-cry/.vite', logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage(), errors = [];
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
  await page.mouse.move(2, 450);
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
      cry: await import('/packages/engine/src/giant-cry.ts'),
      sprouts: await import('/packages/engine/src/sprouts.ts'),
    };
    window.home = { ...mod.odin.position };
    window.step = (seconds) => {
      const { host, app } = goldfantasy, until = t.time + seconds;
      g.paused = false;
      while (t.time < until - 1e-6) {
        mod.odin.health = Math.max(mod.odin.health, 0.95);
        mod.odin.path = [];
        t.advance(1 / 60);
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
  for (const [name, slot] of scenes) {
    const staged = await page.evaluate(({ slot }) => {
      const t = goldfantasy.app.gameSession.game.town, G = grove(false);
      t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
      const { daysPerStep, firstBossDay, secondBossDay } = mod.steps.stepRules;
      t.told = t.told.filter((e) => !/^round:/.test(e));
      t.told.push('round:' + (Math.floor(slot / 2) * daysPerStep + (slot % 2 ? secondBossDay : firstBossDay)), 'aesir-later:99', 'perk-opening', 'perk:study');
      t.editHour(12);
      const v = { x: home.x - G.x, y: home.y - G.y }, n = Math.hypot(v.x, v.y);
      v.x /= n; v.y /= n;
      mod.odin.position = t.grid.nearestWalkable({ x: G.x + v.x * 4, y: G.y + v.y * 4 }); mod.odin.path = [];
      window.bosses ??= {};
      let b = bosses[slot];
      if (b) { b.health = b.vigor; b.windupUntil = -1; t.beasts.push(b); }
      else { mod.boss.sendBoss(t, mod.gate.beyond, slot); b = bosses[slot] = t.beasts.find(mod.boss.isBoss); }
      b.position = t.grid.nearestWalkable({ x: G.x, y: G.y }); b.path = []; b.bornAt = -1;
      // A line of tree children across the way between the giant and Odin.
      window.kids = [];
      for (let i = -3; i <= 3; ++i) {
        const at = t.grid.nearestWalkable({ x: G.x + v.x * 1.8 - v.y * i * 0.7, y: G.y + v.y * 1.8 + v.x * i * 0.7 });
        kids.push(mod.sprouts.makeSprout(t, 0, at, 'warrior'));
      }
      step(0.05);
      mod.cry.forceCry(t, b);
      const from = t.combatEvents().at(-1)?.serial ?? -1n;
      let rear = null;
      for (let i = 0; i < 300 && !rear; ++i) { step(1 / 60); rear = t.combatEvents().find((e) => e.serial > from && e.text === 'cry:rear'); }
      window.t0 = t.time;
      window.before = kids.map((k) => ({ ...k.position }));
      window.focus = { x: b.position.x + v.x * 1.5, y: b.position.y + v.y * 1.5 };
      window.theBoss = b;
      return { boss: mod.boss.bossName(t, b), rear: !!rear };
    }, { slot });
    console.log(name, staged);
    const fps = 24, seconds = 2.8;
    for (let i = 0; i <= Math.ceil(seconds * fps); ++i) {
      await page.evaluate((offset) => { const t = goldfantasy.app.gameSession.game.town; step(Math.max(0, window.t0 + offset - t.time)); }, i / fps);
      const clip = await page.evaluate(() => shoot(window.focus, 2.46, 1200, 760));
      await page.screenshot({ path: resolve(out, `${name}-${String(i).padStart(3, '0')}.png`), clip });
      if (i === 19) await page.evaluate(() => { window.before = kids.map((k) => ({ ...k.position })); });
      if (i === 23) await page.evaluate(() => { window.mid = kids.map((k) => ({ ...k.position })); });
      if (i === 24) {
        // One phone still mid-wave: the page laid out upright, then back.
        await page.setViewportSize({ width: 390, height: 844 });
        await page.evaluate(() => { goldfantasy.host.resize?.(390, 844); });
        await page.evaluate(() => shoot(window.focus, 2.46, 390, 844));
        await page.screenshot({ path: resolve(out, `${name}-phone.png`) });
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.evaluate(() => { goldfantasy.host.resize?.(1440, 900); shoot(window.focus, 2.46, 10, 10); });
      }
    }
    console.log(name, 'thrown', await page.evaluate(() => kids.map((k, i) => {
      const d0 = Math.hypot(before[i].x - theBoss.position.x, before[i].y - theBoss.position.y), d1 = Math.hypot(mid[i].x - theBoss.position.x, mid[i].y - theBoss.position.y);
      return +(d1 - d0).toFixed(2);
    })));
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', resolve(out, `${name}-%03d.png`),
      '-vf', 'scale=900:-1,split[a][b];[a]palettegen[p];[b][p]paletteuse', resolve(out, `${name}.gif`)]);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', resolve(out, `${name}-%03d.png`),
      '-vf', "select='between(n\\,18\\,36)*not(mod(n\\,3))',scale=400:-1,tile=3x2", '-frames:v', '1', resolve(out, `${name}-strip.png`)]);
  }
  if (errors.length) console.log(errors.slice(0, 8));
} finally {
  await browser?.close();
  await server.close();
}
