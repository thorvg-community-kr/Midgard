// Surtr's patterns in today's look and the two studies (`?surtrFx=now|a|b`, `surtr-fx.ts`), each staged on day 9 under
// the fire step's sky with a crowd fighting round Odin, shot at the usual zoom on a desktop, close in, and on a phone
// at its widest; the frame's own cost (`host.render`) is timed over each pattern.
//   node studies/surtr-fx/capture.browser.mjs [--out DIR] [--looks now,a,b] [pattern ...]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  out = resolve(opt('out', '/tmp/claude-1000/surtr-fx')),
  looks = opt('looks', 'now,a,b').split(','),
  valued = new Set(['--out', '--looks']),
  only = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
/** [pattern, how far off Surtr stands from Odin, seconds to film from its telegraph] */
const scenes = [['sweep', 2.6, 2.4], ['rain', 3, 3.2], ['pillars', 3, 3.2], ['eruption', 2, 4.2], ['line', 4, 2.6]]
  .filter(([id]) => !only.length || only.includes(id));
await mkdir(resolve(out, 'shots'), { recursive: true });
const root = resolve('.');
const server = await createServer({
  root, configFile: resolve(root, 'vite.config.ts'), cacheDir: resolve(root, '.vite-surtrfx'), logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;
const results = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  for (const look of looks) for (const phone of [false, true]) {
    const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ steps: true, bosses: true, odinSkills: false, merge: false, kindUpgrades: false })));
    await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5&surtrFx=${look}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 120000 });
    await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
    const frames = (n) => page.evaluate((n) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const t = (window.shotClock += 1 / 30); if (i >= n - 2) host.render(t); else app.render(host.width, host.height, t); } }, n);
    await frames(4);
    for (let i = 0; i < 80; i++) {
      const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
      if (r) { await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; }
      await frames(10);
    }
    for (let i = 0; i < 120 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) { await page.keyboard.press('Escape'); await frames(10); }
    await frames(30);
    await page.evaluate(async () => {
      goldfantasy.app.worldOnly?.(true);
      const g = goldfantasy.app.gameSession.game, t = g.town;
      (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ stream: false });
      t.beasts = [];
      window.mod = {
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        steps: await import('/packages/engine/src/campaign-steps.ts'),
        boss: await import('/packages/engine/src/boss-raids.ts'),
        pat: await import('/packages/engine/src/boss-patterns.ts'),
        geo: await import('/packages/engine/src/geometry.ts'),
        ev: await import('/packages/engine/src/combat-events.ts'),
        mon: await import('/packages/engine/src/town-monsters.ts'),
        odin: (await import('/packages/engine/src/odin-identity.ts')).odinOf(t),
        gate: await import('/packages/engine/src/gate-progression.ts'),
        sky: await import('/packages/engine/src/round-sky.ts'),
        marks: await import('/packages/engine/src/danger-marks.ts'),
      };
      window.home = { ...mod.odin.position };
      window.at = (base, dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
      window.renders = [];
      window.step = (seconds, timed) => {
        const { host, app } = goldfantasy, until = t.time + seconds;
        g.paused = false;
        let k = 0;
        while (t.time < until - 1e-6) {
          const was = t.time;
          mod.odin.health = Math.max(mod.odin.health, 0.95);
          mod.odin.path = [];
          for (const p of t.folk) if (p !== mod.odin && p.health > 0) p.health = Math.max(p.health, 1e3);
          t.advance(1 / 60);
          if (++k % 2 === 0) {
            const t0 = performance.now();
            if (timed) host.render((window.shotClock += 1 / 30)); else app.render(host.width, host.height, (window.shotClock += 1 / 30));
            if (timed) renders.push(performance.now() - t0);
          }
          if (t.time === was) break;
        }
        g.paused = true;
      };
      window.shoot = (p, zoom, w, h, up = 0.5) => {
        const c = g.camera, q = mod.geo.project(p.x, p.y), { host } = goldfantasy;
        for (let i = 0; i < 2; ++i) { c.zoom = zoom; g.zoomGoal = zoom; c.x = q.x; c.y = q.y; host.render((window.shotClock += 1 / 600)); }
        const sx = (q.x - c.x) * c.zoom + host.width / 2, sy = (q.y - c.y) * c.zoom + host.height / 2, k = host.width / innerWidth;
        w = Math.min(w, innerWidth); h = Math.min(h, innerHeight);
        return { x: Math.max(0, Math.min(innerWidth - w, Math.round(sx / k - w / 2))), y: Math.max(0, Math.min(innerHeight - h, Math.round(sy / k - h * up))), width: w, height: h };
      };
      window.stage = (id, dx) => {
        t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
        mod.odin.position = { ...home }; mod.odin.path = [];
        t.told = t.told.filter((e) => !/^round:/.test(e));
        t.told.push('round:9', 'aesir-later:99', 'perk-opening', 'perk:study');
        // The day's battle late on: the fire step's reddened overcast and falling ash.
        mod.sky.tellSky(t, 'round', 0.7, 0.5);
        t.time += 62;
        t.sky.previewTime(t.yearFraction(), t.dayFraction());
        mod.steps.poseStepWeather(t);
        const kinds = ['warrior', 'archer', 'warrior', 'mage', 'warrior'];
        for (let i = 0; i < 30; ++i) {
          const p = mod.sprouts.makeSprout(t, 0, at(home, -2 + (i % 6) * 0.8, -1.6 + Math.floor(i / 6) * 0.8), kinds[i % 5]);
          p.path = []; p.health = 1e3;
        }
        let b = window.surtr;
        if (b) { b.windupUntil = -1; t.beasts.push(b); }
        else { mod.boss.sendBoss(t, mod.gate.beyond, 5); b = window.surtr = t.beasts.find(mod.boss.isBoss); }
        b.position = at(home, -dx, 0.25); b.path = []; b.bornAt = -1;
        b.health = b.vigor * (id === 'eruption' ? 0.3 : 0.45);
        // A crowd of the fire's raiders fighting the children round them.
        const R = mod.ev.MonsterRank, mix = [R.Grunt, R.Swarmer, R.Swarmer, R.Spitter, R.Brute, R.Swarmer];
        const sent = [];
        for (let k = 0; k < 3; ++k) sent.push(...mod.mon.sendRanks(t, mod.gate.beyond, Array.from({ length: 16 }, (_, i) => mix[(i + k) % mix.length])));
        sent.forEach((m, i) => { const a = i * 2.4, r = 2.5 + (i % 7) * 0.55; m.position = t.grid.nearestWalkable({ x: home.x + Math.cos(a) * r + 1, y: home.y + Math.sin(a) * r + 1 }); m.path = []; m.home = { ...m.position }; });
        step(0.05);
        const from = t.combatEvents().at(-1)?.serial ?? -1n;
        if (id !== 'line') mod.pat.forcePattern(t, b, id);
        let begun = null;
        for (let i = 0; i < 60 * 16 && !begun; ++i) {
          if (id === 'line') mod.pat.forcePattern(t, b, 'sweep', false);
          step(1 / 60);
          begun = t.combatEvents().find((e) => e.serial > from && e.cue === mod.ev.CombatCue.Telegraph &&
            (id === 'line' ? !e.text && e.creature < 0 && Math.abs(e.radius - 0.75) < 0.01 : e.text === 'boss:' + id));
        }
        window.t0 = t.time;
        const m = begun?.mark ? mod.marks?.shapeMiddle?.(begun.mark) : begun?.position;
        window.focus = id === 'eruption' ? { ...b.position } : { x: ((m?.x ?? home.x) + b.position.x) / 2 - 0.8, y: ((m?.y ?? home.y) + b.position.y) / 2 - 0.8 };
        return { begun: !!begun, raiders: t.beasts.length, children: t.folk.length - 1 };
      };
    });
    for (const [id, dx, span] of scenes) {
      const staged = await page.evaluate(([id, dx]) => window.stage(id, dx), [id, dx]);
      console.log(look, phone ? 'phone' : 'desk', id, staged);
      const name = `${look}-${id}`;
      if (phone) {
        // One still at the strike's moment the telegraph is fullest, then one just after it lands.
        for (const [k, off] of [[0, span < 3 ? 1.2 : 1.45], [1, span < 3 ? 1.45 : 1.7]]) {
          await page.evaluate((off) => step(Math.max(0, window.t0 + off - goldfantasy.app.gameSession.game.town.time)), off);
          const clip = await page.evaluate(() => shoot(window.focus, 1.9, 390, 844, 0.5));
          await page.screenshot({ path: resolve(out, `shots/${name}-phone-${k}.png`), clip });
        }
        continue;
      }
      // Desktop at the usual zoom, as frames of a loop, timing the frame's own work.
      await page.evaluate(() => { window.renders = []; });
      const fps = 15, n = Math.ceil(span * fps);
      for (let i = 0; i <= n; ++i) {
        await page.evaluate((off) => step(Math.max(0, window.t0 + off - goldfantasy.app.gameSession.game.town.time), true), i / fps);
        const clip = await page.evaluate(() => shoot(window.focus, 2.46, 960, 600, 0.55));
        await page.screenshot({ path: resolve(out, `shots/${name}-f${String(i).padStart(3, '0')}.png`), clip });
      }
      const timing = await page.evaluate(() => { const r = [...renders].sort((a, b) => a - b); return { n: r.length, median: r[Math.floor(r.length / 2)], p95: r[Math.floor(r.length * 0.95)] }; });
      // Close in: the same pattern staged again, six moments.
      await page.evaluate(([id, dx]) => window.stage(id, dx), [id, dx]);
      const close = id === 'eruption' ? [0.3, 1.6, 2.35, 2.45, 2.7, 3.4] : id === 'sweep' ? [0.2, 0.8, 1.25, 1.33, 1.5, 2.0] : id === 'line' ? [0.2, 0.9, 1.3, 1.43, 1.6, 2.1] : [0.2, 0.9, 1.4, 1.5, 1.7, 2.4];
      for (const [k, off] of close.entries()) {
        await page.evaluate((off) => step(Math.max(0, window.t0 + off - goldfantasy.app.gameSession.game.town.time)), off);
        const clip = await page.evaluate(() => shoot(window.focus, 4.5, 640, 420, 0.55));
        await page.screenshot({ path: resolve(out, `shots/${name}-close-${k}.png`), clip });
      }
      results.push({ look, id, timing, close });
    }
    if (errors.length) console.log(look, errors.slice(0, 6));
    await context.close();
  }
  await writeFile(resolve(out, 'results.json'), JSON.stringify(results, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
