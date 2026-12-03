// A giant's war cry (`giant-cry.ts`) drawn by the real renderer: a brute of each family and a giant boss set down by
// Odin's line among a few raiders, made to rear and cry (`forceCry`), shot as a strip across the rear, the cry and the
// heartened horde; and a strip where a heavy blow cuts the rear short. Writes shots/ and strips.json into --out.
//   node studies/giant-cry/capture.browser.mjs [--root DIR] [--out DIR]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  root = resolve(opt('root', '.')),
  out = resolve(opt('out', 'artifacts/refactor/giant-cry'));
await mkdir(resolve(out, 'shots'), { recursive: true });
/** [name, day, a boss slot or -1 for a brute, cut short by a heavy blow] */
const scenes = [
  ['frost-giant', 5, -1, false], ['fire-giant', 8, -1, false],
  ['frost-lord', 5, 2, false], ['frost-giant-cut', 5, -1, true],
];
const offsets = [0.05, 0.4, 0.75, 0.85, 1.0, 1.3, 2.0, 4.0];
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
  await page.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ steps: true, bosses: true, odinSkills: false, merge: false, kindUpgrades: false, giantCry: true })));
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
      boss: await import('/packages/engine/src/boss-raids.ts'),
      cry: await import('/packages/engine/src/giant-cry.ts'),
      geo: await import('/packages/engine/src/geometry.ts'),
      person: await import('/packages/engine/src/person.ts'),
      ranks: await import('/packages/engine/src/monster-ranks.ts'),
      events: await import('/packages/engine/src/combat-events.ts'),
      steps: await import('/packages/engine/src/campaign-steps.ts'),
      odin: (await import('/packages/engine/src/odin-identity.ts')).odinOf(t),
      gate: await import('/packages/engine/src/gate-progression.ts'),
      strike: await import('/packages/engine/src/strike-kind.ts'),
    };
    window.usualZoom = g.camera.zoom;
    window.home = { ...mod.odin.position };
    window.at = (base, dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
    window.child = (base, dx, dy, kind) => { const p = mod.sprouts.makeSprout(t, 0, at(base, dx, dy), kind); p.path = []; p.health = 1e3; return p; };
    window.raider = (pos, rank) => {
      const m = new mod.person.Monster(t.nextMonster++, 0, pos);
      m.raider = true; m.home = { ...pos }; m.prey = -1; m.health = 10; m.strength = 0.1; m.bornAt = -1;
      mod.ranks.rankMonster(m, rank);
      m.health = m.vigor = 1e4;
      t.beasts.push(m);
      return m;
    };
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
  });
  for (const [name, day, slot, cut] of scenes) {
    const staged = await page.evaluate(({ day, slot, cut }) => {
      const t = goldfantasy.app.gameSession.game.town, R = mod.events.MonsterRank;
      t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
      mod.odin.position = { ...home }; mod.odin.path = [];
      t.told = t.told.filter((e) => !/^round:/.test(e) && e !== mod.cry.cryTold);
      // The Æsir's offer is put by, so no cards stand over the field.
      t.told.push('round:' + day, 'aesir-later:99', 'perk-opening', 'perk:study');
      t.editHour(12);
      const kinds = ['warrior', 'archer', 'breaker', 'mage'];
      for (let i = 0; i < 8; ++i) child(home, -1.2 + (i % 4) * 0.8, (i < 4 ? -0.6 : 0.6), kinds[i % 4]);
      let giant;
      if (slot >= 0) {
        mod.boss.sendBoss(t, mod.gate.beyond, slot);
        giant = t.beasts.find(mod.boss.isBoss);
        giant.health = giant.vigor = 1e5;
      } else giant = raider(at(home, -4.2, 0.2), R.Brute);
      giant.position = at(home, -4.2, 0.2); giant.path = []; giant.bornAt = -1;
      const crowd = [R.Grunt, R.Swarmer, R.Swarmer, R.Grunt, R.Swarmer, R.Grunt, R.Swarmer, R.Swarmer];
      for (const [i, r] of crowd.entries()) raider(at(home, -3.2 - (i % 4) * 0.9, -1.6 + Math.floor(i / 4) * 3.2), r);
      step(0.05);
      mod.cry.forceCry(t, giant);
      const from = t.combatEvents().at(-1)?.serial ?? -1n;
      let begun = null;
      for (let i = 0; i < 120 && !begun; ++i) {
        step(1 / 60);
        begun = t.combatEvents().find((e) => e.serial > from && e.text === 'cry:rear' && e.creature === giant.id);
      }
      window.t0 = t.time;
      window.giant = giant;
      window.cutAt = cut ? t.time + 0.35 : Infinity;
      window.focus = { x: giant.position.x + 1.4 - 1, y: giant.position.y + 0.4 - 1 };
      return { begun: !!begun, family: mod.steps.familyOf(t, giant), boss: slot >= 0 ? mod.boss.bossName(t, giant) : 'brute' };
    }, { day, slot, cut });
    console.log(name, staged);
    const frames = [];
    for (const [i, offset] of offsets.entries()) {
      const counted = await page.evaluate((offset) => {
        const t = goldfantasy.app.gameSession.game.town;
        // The heavy blow: a crushing blow of Odin's lands on the giant as it rears.
        if (t.time < window.cutAt && window.t0 + offset >= window.cutAt) {
          step(Math.max(0, window.cutAt - t.time));
          t.blows.push({ serial: t.nextBlow++, from: { ...mod.odin.position }, to: { ...giant.position }, damage: 1, onPerson: false, ranged: false,
            at: t.time, person: mod.odin.id, attacker: mod.odin.id, creature: giant.id, strike: mod.strike.StrikeKind.Crush, primary: true });
        }
        step(Math.max(0, window.t0 + offset - t.time));
        return { heartened: t.beasts.filter((m) => mod.cry.heartenedByCry(t, m)).length, cries: mod.cry.criesLetOut(t), rearing: giant.windupUntil >= 0 };
      }, offset);
      const clip = await page.evaluate(() => shoot({ x: giant.position.x + 0.6, y: giant.position.y + 0.6 }, 3.2, 900, 560, 0.55));
      const file = `shots/${name}-${i}.png`;
      await page.screenshot({ path: resolve(out, file), clip });
      frames.push({ file, offset, ...counted });
    }
    strips.push({ name, ...staged, frames });
  }
  if (errors.length) console.log(errors.slice(0, 8));
  await writeFile(resolve(out, 'strips.json'), JSON.stringify(strips, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
