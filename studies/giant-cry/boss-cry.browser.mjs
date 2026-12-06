// A giant boss's war cry (`giant-cry.ts`, picture `giant-cry-look.ts`) in the real app at the desktop's widest zoom
// (2.46): the frost giant lord and the fire giant captain set down by Odin and a line of tree children, the stream
// off, made to rear (`forceCry`), shot every 1/15 s from the rear through the wave. Writes PNG frames, a strip per boss
// and a GIF per boss under --out (ffmpeg).
//   node studies/giant-cry/boss-cry.browser.mjs [--out DIR]
import { mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2), i = args.indexOf('--out'),
  out = resolve(i < 0 ? '/tmp/claude-1000/giant-cry' : args[i + 1]), root = resolve('.');
await mkdir(resolve(out, 'shots'), { recursive: true });
const server = await createServer({
  root, configFile: resolve(root, 'vite.config.ts'), cacheDir: resolve(root, '.vite-cry'), logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ steps: true, bosses: true, giantCry: true, odinSkills: false, merge: false, kindUpgrades: false })));
  await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const frames = (n) => page.evaluate((n) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const t = (window.shotClock += 1 / 30); if (i >= n - 2) host.render(t); else app.render(host.width, host.height, t); } }, n);
  await frames(4);
  for (let k = 0; k < 60; k++) {
    const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
    if (r) { await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; }
    await frames(10);
  }
  for (let k = 0; k < 120 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); k++) { await page.keyboard.press('Escape'); await frames(10); }
  await frames(30);
  await page.mouse.move(2, 450);
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ stream: false });
    t.beasts = [];
    window.mod = {
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      steps: await import('/packages/engine/src/campaign-steps.ts'),
      boss: await import('/packages/engine/src/boss-raids.ts'),
      cry: await import('/packages/engine/src/giant-cry.ts'),
      geo: await import('/packages/engine/src/geometry.ts'),
      odin: (await import('/packages/engine/src/odin-identity.ts')).odinOf(t),
      gate: await import('/packages/engine/src/gate-progression.ts'),
    };
    window.home = { ...mod.odin.position };
    window.at = (base, dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
    window.step = (seconds) => {
      const { host, app } = goldfantasy, until = t.time + seconds;
      g.paused = false;
      let k = 0;
      while (t.time < until - 1e-6) {
        mod.odin.health = Math.max(mod.odin.health, 0.95);
        mod.odin.path = [];
        for (const p of t.folk) if (p !== mod.odin && p.health > 0) p.health = Math.max(p.health, 1e3);
        t.advance(1 / 60);
        if (++k % 2 === 0) app.render(host.width, host.height, (window.shotClock += 1 / 30));
      }
      g.paused = true;
    };
    window.shoot = (p, zoom) => {
      const c = g.camera, q = mod.geo.project(p.x, p.y);
      for (let k = 0; k < 3; ++k) { c.zoom = zoom; g.zoomGoal = zoom; c.x = q.x; c.y = q.y; goldfantasy.host.render((window.shotClock += 1 / 600)); }
    };
    window.stage = (slot) => {
      t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
      mod.odin.position = { ...home }; mod.odin.path = [];
      const { daysPerStep, firstBossDay, secondBossDay } = mod.steps.stepRules;
      t.told = t.told.filter((e) => !/^round:/.test(e));
      t.told.push('round:' + (Math.floor(slot / 2) * daysPerStep + (slot % 2 ? secondBossDay : firstBossDay)), 'aesir-later:99', 'perk-opening', 'perk:study');
      t.editHour(12);
      const kinds = ['warrior', 'archer', 'warrior', 'mage'];
      for (let k = 0; k < 10; ++k) { const p = mod.sprouts.makeSprout(t, 0, at(home, -1.2 + (k % 5) * 0.7, (k < 5 ? -0.7 : 0.7) + (k % 2) * 0.2, kinds[k % 4])); p.path = []; p.health = 1e3; }
      mod.boss.sendBoss(t, mod.gate.beyond, slot);
      const b = t.beasts.find(mod.boss.isBoss);
      b.position = at(home, -3.2, 0.25); b.path = []; b.bornAt = -1; b.vigor = b.health = 1e7;
      step(0.1);
      mod.cry.forceCry(t, b);
      window.focus = { x: (home.x + b.position.x) / 2 - 1, y: (home.y + b.position.y) / 2 - 1 };
      return mod.boss.bossName(t, b);
    };
  });
  for (const slot of [2, 4]) {
    const name = await page.evaluate((slot) => stage(slot), slot), tag = name.replace(/\W+/g, '-').toLowerCase(), files = [];
    for (let k = 0; k <= 30; ++k) {
      await page.evaluate(() => step(1 / 15));
      await page.evaluate(() => shoot(window.focus, 2.46));
      const file = resolve(out, 'shots', `${tag}-${String(k).padStart(3, '0')}.png`);
      await page.screenshot({ path: file, clip: { x: 220, y: 130, width: 1000, height: 640 } });
      files.push(file);
    }
    const cries = await page.evaluate(() => mod.cry.criesLetOut(goldfantasy.app.gameSession.game.town));
    console.log(name, 'cries let out', cries);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '15', '-i', resolve(out, 'shots', `${tag}-%03d.png`), '-vf', 'scale=640:-1:flags=lanczos', resolve(out, `${tag}.gif`)]);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', resolve(out, 'shots', `${tag}-%03d.png`), '-vf', 'select=not(mod(n\\,3)),scale=400:-1,tile=4x3', '-frames:v', '1', resolve(out, `${tag}-strip.png`)]);
  }
  if (errors.length) console.log(errors.slice(0, 8));
} finally {
  await browser?.close();
  await server.close();
}
