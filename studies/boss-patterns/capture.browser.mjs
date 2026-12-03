// Every boss pattern (`boss-patterns.ts`) drawn by the real renderer at the usual zoom, as a strip across its life
// (the mark filling, the strike, what it leaves), for `artifacts/refactor/boss-patterns/gallery.html`. Each boss is set
// down by Odin and a handful of tree children, the stream off, and made to take up the pattern (`forcePattern`).
//   node studies/boss-patterns/capture.browser.mjs [--root DIR] [--out DIR] [--animate] [pattern ...]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  root = resolve(opt('root', '.')),
  out = resolve(opt('out', 'artifacts/refactor/boss-patterns')),
  valued = new Set(['--root', '--out']), animate = args.includes('--animate'),
  only = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
await mkdir(resolve(out, 'shots'), { recursive: true });
/** [boss slot, pattern, how far off the boss stands, the strip's offsets from the moment it begins] */
const single = (f) => [0.05, f * 0.45, f * 0.88, f + 0.04, f + 0.2, f + 0.6];
const scenes = [
  [0, 'slam', 2.6, single(1.6)], [0, 'hammer', 2.4, single(1.3)], [0, 'shockwave', 4.5, [0.1, 0.6, 1.15, 1.3, 1.5, 1.85]],
  [1, 'uproot', 0, [0.1, 0.6, 1.2, 1.9, 2.3, 3.0, 3.6, 4.2, 5.0, 5.8]], [1, 'throw', 5.5, [0.1, 0.5, 0.95, 1.3, 1.7, 1.95, 2.4]], [1, 'slam', 2.6, single(1.6)],
  [2, 'breath', 2.8, single(1.3)], [2, 'lunge', 3.2, [0.1, 0.45, 0.85, 0.95, 1.1, 1.5]], [2, 'shards', 4.5, single(1.1)], [2, 'slam', 2.6, single(1.6)],
  [3, 'graves', 3, [0.1, 0.7, 1.3, 1.45, 1.8, 2.6]], [3, 'charge', 5, [0.1, 0.6, 1.1, 1.25, 1.45, 1.9]], [3, 'axe', 2.4, single(1.2)],
  [4, 'charge', 5, [0.1, 0.6, 1.1, 1.25, 1.45, 1.9]], [4, 'firebreath', 2.8, [...single(1.3), 2.6]], [4, 'boulder', 5.5, [0.1, 0.5, 0.95, 1.3, 1.7, 1.95, 2.6]],
  [5, 'sweep', 2.6, single(1.3)], [5, 'rain', 3, [0.1, 0.8, 1.2, 1.38, 1.5, 1.7, 2.0, 2.4, 3.0], true], [5, 'pillars', 3, [0.1, 0.8, 1.5, 1.65, 1.8, 2.1, 2.6], true],
  [0, 'roar', 3, [0.05, 0.3, 0.6, 1.0, 1.5, 2.5]], [2, 'roar', 3, [0.05, 0.3, 0.6, 1.0, 1.5, 2.5]], [5, 'roar', 3, [0.05, 0.3, 0.6, 1.0, 1.5, 2.5], true],
  [5, 'eruption', 2, [0.1, 0.9, 1.6, 2.2, 2.45, 2.6, 2.9, 3.6], true],
].filter(([, id]) => !only.length || only.includes(id));
const server = await createServer({
  root, configFile: resolve(root, 'vite.config.ts'), cacheDir: resolve(out, '.vite'), logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;
const strips = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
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
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      steps: await import('/packages/engine/src/campaign-steps.ts'),
      boss: await import('/packages/engine/src/boss-raids.ts'),
      pat: await import('/packages/engine/src/boss-patterns.ts'),
      marks: await import('/packages/engine/src/danger-marks.ts'),
      geo: await import('/packages/engine/src/geometry.ts'),
      map: await import('/packages/engine/src/world-map.ts'),
      ranks: await import('/packages/engine/src/combat-events.ts'),
      odin: (await import('/packages/engine/src/odin-identity.ts')).odinOf(t),
      gate: await import('/packages/engine/src/gate-progression.ts'),
    };
    // The game opens at its closest view (the arrival); the strips are shot at the usual play zoom.
    window.usualZoom = 3.2;
    window.home = { ...mod.odin.position };
    window.at = (base, dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
    window.child = (base, dx, dy, kind) => { const p = mod.sprouts.makeSprout(t, 0, at(base, dx, dy), kind); p.path = []; p.health = 1e3; return p; };
    window.step = (seconds) => {
      const { host, app } = goldfantasy, until = t.time + seconds;
      g.paused = false;
      let k = 0;
      while (t.time < until - 1e-6) {
        const was = t.time;
        mod.odin.health = Math.max(mod.odin.health, 0.95);
        mod.odin.path = [];
        for (const p of t.folk) if (p !== mod.odin && p.health > 0) p.health = Math.max(p.health, 1e3);
        t.advance(1 / 60);
        if (++k % 2 === 0) app.render(host.width, host.height, (window.shotClock += 1 / 30));
        if (t.time === was) break;
      }
      g.paused = true;
    };
    window.shoot = (p, zoom, w, h, up = 0.6) => {
      const c = g.camera, q = mod.geo.project(p.x, p.y);
      for (let i = 0; i < 3; ++i) { c.zoom = zoom; g.zoomGoal = zoom; c.x = q.x; c.y = q.y; goldfantasy.host.render((window.shotClock += 1 / 600)); }
      const sx = (q.x - c.x) * c.zoom + goldfantasy.host.width / 2, sy = (q.y - c.y) * c.zoom + goldfantasy.host.height / 2;
      return { x: Math.max(0, Math.min(goldfantasy.host.width - w, Math.round(sx - w / 2))), y: Math.max(0, Math.min(goldfantasy.host.height - h, Math.round(sy - h * up))), width: w, height: h };
    };
    window.bosses = {};
    window.bossOf = (slot) => {
      let b = bosses[slot];
      if (b) { b.health = b.vigor; b.windupUntil = -1; t.beasts.push(b); }
      else { mod.boss.sendBoss(t, mod.gate.beyond, slot); b = bosses[slot] = t.beasts.find(mod.boss.isBoss); }
      return b;
    };
    /** The tree nearest home between three and seven tiles off, and a spot a tile and a half from it toward home. */
    window.byTree = () => {
      const m = t.world;
      let best = null, gap = Infinity;
      for (let y = Math.floor(home.y - 8); y <= home.y + 8; ++y) for (let x = Math.floor(home.x - 8); x <= home.x + 8; ++x) {
        if (!m.inside(x, y) || m.at(x, y).trees <= 0) continue;
        const f = mod.map.treePosition(m, x, y, m.at(x, y).trees - 1), d = Math.hypot(f.x - home.x, f.y - home.y);
        if (d >= 3 && d <= 7 && d < gap) { gap = d; best = f; }
      }
      if (!best) return at(home, 3, 0);
      const k = 1.5 / gap;
      return t.grid.nearestWalkable({ x: best.x + (home.x - best.x) * k, y: best.y + (home.y - best.y) * k });
    };
  });
  for (const [slot, id, dx, offsets, close] of scenes) {
    const staged = await page.evaluate(({ slot, id, dx }) => (window.restage = (slot, id, dx) => {
      const t = goldfantasy.app.gameSession.game.town;
      t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
      mod.odin.position = { ...home }; mod.odin.path = [];
      const { daysPerStep, firstBossDay, secondBossDay } = mod.steps.stepRules;
      t.told = t.told.filter((e) => !/^round:/.test(e));
      t.told.push('round:' + (Math.floor(slot / 2) * daysPerStep + (slot % 2 ? secondBossDay : firstBossDay)), 'aesir-later:99', 'perk-opening', 'perk:study');
      t.editHour(12);
      const kinds = ['warrior', 'archer', 'breaker', 'mage'];
      for (let i = 0; i < 10; ++i) child(home, -1.2 + (i % 5) * 0.7, (i < 5 ? -0.7 : 0.7) + (i % 2) * 0.2, kinds[i % 4]);
      const b = bossOf(slot);
      b.position = id === 'uproot' ? byTree() : at(home, -dx, 0.25);
      b.path = []; b.bornAt = -1;
      // Its second phase (from half its health) for the patterns kept for it, the roar into it, and the eruption at a third.
      if (id === 'eruption') b.health = b.vigor * 0.3;
      else if (['roar', ...mod.pat.phaseTwoOnly[mod.pat.bossKind(t, b)]].includes(id)) b.health = b.vigor * 0.45;
      step(0.05);
      mod.pat.forcePattern(t, b, id);
      const from = t.combatEvents().at(-1)?.serial ?? -1n;
      let begun = null;
      for (let i = 0; i < 360 && !begun; ++i) {
        step(1 / 60);
        begun = t.combatEvents().find((e) => e.serial > from && e.cue === mod.ranks.CombatCue.Telegraph &&
          (e.text === 'boss:' + id || (id === 'uproot' && e.text === 'boss:pull') || (id === 'slam' && e.creature === b.id && e.radius > 0)));
      }
      window.t0 = t.time;
      const mark = begun?.mark;
      window.focus = id === 'graves' || id === 'eruption' ? { ...b.position }
        : mark ? (() => { const m = mod.marks.shapeMiddle(mark); return { x: (m.x + b.position.x) / 2, y: (m.y + b.position.y) / 2 }; })()
          : { x: (home.x + b.position.x) / 2, y: (home.y + b.position.y) / 2 };
      // A tall boss stands up out of the clip: the clip is set a little above the action.
      window.focus = { x: window.focus.x - 1.3, y: window.focus.y - 1.3 };
      return { boss: mod.boss.bossName(t, b), begun: !!begun };
    })(slot, id, dx), { slot, id, dx });
    console.log(slot, id, staged);
    const frames = [], fps = 24;
    const samples = animate ? Array.from({ length: Math.ceil(offsets.at(-1) * fps) + 1 }, (_, i) => i / fps) : offsets;
    for (const [i, offset] of samples.entries()) {
      await page.evaluate((offset) => { const t = goldfantasy.app.gameSession.game.town; step(Math.max(0, window.t0 + offset - t.time)); }, offset);
      const clip = await page.evaluate((animate) => animate ? shoot(window.focus, usualZoom * 0.73, 800, 520, 0.72) : shoot(window.focus, usualZoom, 720, 460), animate);
      const file = `shots/${staged.boss.replace(/\W+/g, '-').toLowerCase()}-${id}-${animate ? String(i).padStart(3, '0') : i}.png`;
      await page.screenshot({ path: resolve(out, file), clip });
      frames.push({ file, offset });
    }
    strips.push({ boss: staged.boss, pattern: id, begun: staged.begun, frames });
    if (close && !animate) {
      // The same moments again, close in: staged afresh so the pattern runs as before.
      const near = [];
      await page.evaluate(({ slot, id, dx }) => window.restage(slot, id, dx), { slot, id, dx });
      for (const [i, offset] of offsets.entries()) {
        await page.evaluate((offset) => { const t = goldfantasy.app.gameSession.game.town; step(Math.max(0, window.t0 + offset - t.time)); }, offset);
        const clip = await page.evaluate(() => shoot(window.focus, 5, 900, 560));
        const file = `shots/${staged.boss.replace(/\W+/g, '-').toLowerCase()}-${id}-close-${i}.png`;
        await page.screenshot({ path: resolve(out, file), clip });
        near.push({ file, offset });
      }
      strips.at(-1).close = near;
    }
  }
  if (errors.length) console.log(errors.slice(0, 8));
  // A few patterns shot again take their own places among the strips already shot.
  let kept = [];
  if (only.length) try { kept = JSON.parse(await readFile(resolve(out, 'strips.json'), 'utf8')); } catch { kept = []; }
  const merged = kept.map((old) => strips.find((s) => s.boss === old.boss && s.pattern === old.pattern) ?? old);
  for (const s of strips) if (!merged.includes(s)) merged.push(s);
  await writeFile(resolve(out, 'strips.json'), JSON.stringify(merged, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
