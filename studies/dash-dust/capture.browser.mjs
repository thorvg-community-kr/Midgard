// A dash's dust in each study look (`dashDustRules.look` in `dash-wake.ts`: now, a, b, c) as GIFs, for a comparison
// page: the skeleton king's charge, the frost giant lord's lunge, a rime dead's Charge and a tree child's Piercing
// charge, each at zoom 2.46 and 4, in real time at 15 frames a second, the view fixed round the lane.
//   node studies/dash-dust/capture.browser.mjs [--out DIR] [--looks now,a,b,c] [--only charge,lunge,raider,child] [--zooms 2.46,4]
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  out = resolve(opt('out', '/tmp/claude-1000/dash-dust')),
  looks = opt('looks', 'now,a,b,c').split(','),
  only = opt('only', 'lunge,charge,raider,child').split(','),
  zooms = opt('zooms', '2.46,4').split(',').map(Number),
  tag = opt('tag', ''),
  fps = 15;
const skills = {
  charge: { title: "Skeleton king's charge", seconds: 2.4, box: [1440, 900] },
  lunge: { title: "Frost giant lord's lunge", seconds: 2.0, box: [1440, 900] },
  raider: { title: "Rime dead's Charge", seconds: 1.6, box: [900, 560] },
  'raider-early': { title: "Rime dead's Charge stopped early (its mark 1.5 tiles off)", seconds: 1.6, box: [900, 560] },
  child: { title: "Tree child's Piercing charge", seconds: 1.4, box: [900, 560] },
};
const server = await createServer({
  logLevel: 'error', cacheDir: resolve('.vite-chargedust'),
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
});
let browser;
const errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('midgard.experiments', JSON.stringify({ steps: true, bosses: true, odinSkills: false, merge: false, kindUpgrades: true })));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const render = (n) => page.evaluate((n) => { const { host, app } = goldfantasy; for (let i = 0; i < n; i++) { const t = (window.shotClock += 1 / 30); if (i >= n - 2) host.render(t); else app.render(host.width, host.height, t); } }, n);
  await render(4);
  for (let i = 0; i < 60; i++) {
    const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
    if (r) { await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); break; }
    await render(10);
  }
  for (let i = 0; i < 120 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) { await page.keyboard.press('Escape'); await render(10); }
  await render(30);
  await page.mouse.move(2, 450);
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    goldfantasy.app.worldOnly?.(true);
    (await import('/packages/engine/src/raid-progression.ts')).setInvasionDials({ stream: false });
    t.beasts = [];
    window.mod = {
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      steps: await import('/packages/engine/src/campaign-steps.ts'),
      boss: await import('/packages/engine/src/boss-raids.ts'),
      pat: await import('/packages/engine/src/boss-patterns.ts'),
      marks: await import('/packages/engine/src/danger-marks.ts'),
      geo: await import('/packages/engine/src/geometry.ts'),
      ranks: await import('/packages/engine/src/combat-events.ts'),
      monsters: await import('/packages/engine/src/town-monsters.ts'),
      foe: await import('/packages/engine/src/foe-skills.ts'),
      kind: await import('/packages/engine/src/kind-skills.ts'),
      dust: await import('/packages/native-renderer/src/dash-wake.ts'),
      odin: (await import('/packages/engine/src/odin-identity.ts')).odinOf(t),
      gate: await import('/packages/engine/src/gate-progression.ts'),
    };
    window.home = { ...mod.odin.position };
    window.at = (base, dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
    window.held = [];
    window.step = (seconds, every = 2) => {
      const { host, app } = goldfantasy, until = t.time + seconds;
      g.paused = false;
      let k = 0;
      while (t.time < until - 1e-6) {
        mod.odin.health = 1; mod.odin.path = []; mod.odin.position = { ...home };
        for (const [q, w] of window.pinFolk ?? []) { q.position = { ...w }; q.path = []; }
        for (const p of t.folk) if (p !== mod.odin && p.health > 0) p.health = Math.max(p.health, 1e3);
        for (const f of t.beasts) f.health = Math.max(f.health, f.vigor ?? 1e3);
        t.advance(1 / 60);
        if (++k % every === 0) app.render(host.width, host.height, (window.shotClock += every / 60));
      }
      g.paused = true;
    };
    window.view = (p, zoom) => {
      const c = g.camera, q = mod.geo.project(p.x, p.y);
      c.zoom = zoom; g.zoomGoal = zoom; c.x = q.x; c.y = q.y;
    };
    window.clip = (p, w, h) => {
      const c = g.camera, q = mod.geo.project(p.x, p.y);
      const sx = (q.x - c.x) * c.zoom + goldfantasy.host.width / 2, sy = (q.y - c.y) * c.zoom + goldfantasy.host.height / 2;
      return { x: Math.max(0, Math.min(goldfantasy.host.width - w, Math.round(sx - w / 2))), y: Math.max(0, Math.min(goldfantasy.host.height - h, Math.round(sy - h * 0.6))), width: w, height: h };
    };
    window.bosses = {};
    /** A clean field: nobody but Odin, the day set, and what lies on the ground given time to go. */
    window.clean = (day) => {
      t.beasts = []; t.folk = t.folk.filter((p) => p === mod.odin);
      t.told = t.told.filter((e) => !/^round:/.test(e));
      t.told.push('round:' + day, 'aesir-later:99', 'perk-opening', 'perk:study');
      t.editHour(12);
      step(4, 6);
    };
    window.stage = (skill, zoom) => {
      const { daysPerStep, firstBossDay, secondBossDay } = mod.steps.stepRules;
      const day = { charge: daysPerStep + secondBossDay, lunge: daysPerStep + firstBossDay, raider: 2, 'raider-early': 2, child: 2 }[skill];
      window.pinFolk = [];
      clean(day);
      if (skill === 'charge' || skill === 'lunge') {
        const slot = skill === 'charge' ? 3 : 2;
        for (let i = 0; i < 6; ++i) { const p = mod.sprouts.makeSprout(t, 0, at(home, -0.6 + (i % 3) * 0.6, i < 3 ? -0.6 : 0.6), 'warrior'); p.path = []; }
        let b = bosses[slot];
        if (b) { b.health = b.vigor; b.windupUntil = -1; t.beasts.push(b); }
        else { mod.boss.sendBoss(t, mod.gate.beyond, slot); b = bosses[slot] = t.beasts.find(mod.boss.isBoss); }
        b.position = at(home, -(skill === 'charge' ? 5 : 3.4), 0.25); b.path = []; b.bornAt = -1;
        step(0.05);
        mod.pat.forcePattern(t, b, skill);
        const from = t.combatEvents().at(-1)?.serial ?? -1n;
        let begun = null;
        for (let i = 0; i < 360 && !begun; ++i) {
          step(1 / 60, 1);
          begun = t.combatEvents().find((e) => e.serial > from && e.cue === mod.ranks.CombatCue.Telegraph && e.text === 'boss:' + skill);
        }
        const m = begun?.mark ? mod.marks.shapeMiddle(begun.mark) : home;
        window.focus = { x: m.x - 0.6, y: m.y - 0.6 };
        view(focus, zoom);
        return !!begun;
      }
      const R = mod.ranks.MonsterRank;
      if (skill === 'raider' || skill === 'raider-early') {
        Object.assign(mod.foe.foeSkillRules.cooldown, { least: 0.3, most: 0.5 });
        mod.foe.foeSkillRules.earlySlow = 1;
        for (let i = 0; i < 4; ++i) { const p = mod.sprouts.makeSprout(t, 0, at(home, -0.6, (i - 1.5) * 0.6), 'warrior'); p.path = []; }
        let f;
        for (let tries = 0; tries < 60; ++tries) {
          [f] = mod.monsters.sendRanks(t, 0, [R.Grunt]);
          const places = t.map().dungeons();
          let i = places.findIndex((d) => d.kind === 1);
          if (i < 0) i = places.push({ name: 'stand-in', kind: 1, origin: { x: 0, y: 0 }, discovered: true, retired: true }) - 1;
          f.lair = i;
          if (mod.foe.foeSkillOf(t, f) === mod.foe.FoeSkill.Charge) break;
          t.beasts.splice(t.beasts.indexOf(f), 1);
        }
        const start = at(home, -5, 0);
        f.position = { ...start }; f.path = []; f.health = 1e4; f.ready = t.time + 0.1;
        const n0 = mod.foe.foeCasts(t).length;
        let c = null;
        for (let i = 0; i < 900 && !c; ++i) { if (!f.windupUntil || f.windupUntil < t.time) f.position = { ...start }; step(1 / 60, 1); c = mod.foe.foeCasts(t).slice(n0).find((k) => k.skill === mod.foe.FoeSkill.Charge); }
        window.probe = { f, from: { ...c.from }, most: 0, cast: c };
        window.pinFolk = t.folk.filter((q) => q !== mod.odin).map((q) => [q, { ...q.position }]);
        if (!c) return 'raider: skill ' + mod.foe.foeSkillOf(t, f) + ' casts ' + mod.foe.foeCasts(t).length;
        if (skill === 'raider-early') {
          // Its mark steps up to 1.5 tiles off along its lane: the Charge ends when its body reaches it.
          const g = Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y), u = 1.5 / g, near = { x: c.from.x + (c.to.x - c.from.x) * u, y: c.from.y + (c.to.y - c.from.y) * u };
          for (const q of t.folk) if (q !== mod.odin) { q.position = { x: near.x + (q.id % 3 - 1) * 0.3, y: near.y + (q.id % 2) * 0.3 }; q.path = []; }
          window.pinFolk = t.folk.filter((q) => q !== mod.odin).map((q) => [q, { ...q.position }]);
        }
        window.focus = c ? { x: (c.from.x + c.to.x) / 2 - 0.3, y: (c.from.y + c.to.y) / 2 - 0.3 } : home;
        view(focus, zoom);
        return !!c;
      }
      // A tree child of the second tier holding a spear, raiders a couple of tiles off.
      let p;
      for (let tries = 0; tries < 60; ++tries) {
        p = mod.sprouts.makeSprout(t, 0, at(home, -1, 0), 'warrior');
        p.level = 2;
        if (mod.kind.kindSkillsOf(t, p).includes('charge')) break;
        t.folk.splice(t.folk.indexOf(p), 1);
      }
      p.path = [];
      const pinned = [[p, { ...p.position }]];
      for (let i = 0; i < 4; ++i) { const [f] = mod.monsters.sendRanks(t, 0, [R.Grunt]); f.position = at(home, -3.8 - (i % 2) * 0.4, (i - 1.5) * 0.45); f.path = []; f.health = 1e4; pinned.push([f, { ...f.position }]); }
      let c = null;
      for (let i = 0; i < 900 && !c; ++i) { for (const [q, w] of pinned) q.position = { ...w }; step(1 / 60, 1); const k = mod.kind.castOf(t, p); if (k?.skill === 'charge') c = k; }
      if (!c) return 'child: skills ' + mod.kind.kindSkillsOf(t, p) + ' activity ' + p.activity + ' level ' + p.level + ' exp ' + JSON.stringify(localStorage.getItem('midgard.experiments'));
      window.focus = { x: (c.from.x + c.to.x) / 2 - 0.3, y: (c.from.y + c.to.y) / 2 - 0.3 };
      view(focus, zoom);
      return true;
    };
  });
  const made = [];
  for (const look of looks) {
    await page.evaluate((look) => { mod.dust.dashDustRules.look = look; mod.dust.dashWakeTrace.length = 0; }, look);
    for (const skill of only) for (const zoom of zooms) {
      const ok = await page.evaluate(({ skill, zoom }) => window.stage(skill, zoom), { skill, zoom });
      const name = `${skill}-${look}${tag}-${zoom}`, dir = resolve(out, 'frames', name);
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      const [w, h] = skills[skill].box.map((v) => Math.round(v * (zoom < 3 ? 0.7 : 1)));
      const n = Math.round(skills[skill].seconds * fps);
      for (let i = 0; i < n; i++) {
        const box = await page.evaluate(({ w, h }) => { step(1 / 15, 2); if (window.probe) probe.most = Math.max(probe.most, Math.hypot(probe.f.position.x - probe.from.x, probe.f.position.y - probe.from.y)); goldfantasy.host.render((window.shotClock += 1 / 600)); return clip(focus, w, h); }, { w, h });
        await page.screenshot({ path: resolve(dir, `${String(i).padStart(3, '0')}.png`), clip: box });
      }
      const gif = resolve(out, `${name}.gif`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', resolve(dir, '%03d.png'),
        '-vf', 'scale=min(720\\,iw):-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none', '-loop', '0', gif]);
      made.push({ skill, look, zoom, file: `${name}.gif`, ok });
      // Every bank puff laid behind its body: screen pixels along the way, the puff's against the body's.
      const [laid, banks, probe] = await page.evaluate(() => { const p = window.probe; window.probe = null; return [mod.dust.dashWakeTrace.splice(0), mod.dust.dashBankEnds.splice(0), p && { fid: p.f.id, cid: p.cast.creature, most: p.most, start: p.cast.start, contact: p.cast.contact, to: p.cast.to, from: p.from }]; });
      const past = laid.filter((l) => l.puff > l.body + 0.5).length, ends = laid.filter((l) => l.stop).map((l) => `${Math.round(l.puff)}/${Math.round(l.body)}`);
      console.log(name, ok, 'puffs', laid.length, 'past the body', past, 'stop (puff/body px)', ends.join(' '), JSON.stringify(banks), JSON.stringify(probe));
    }
  }
  const order = ['now', 'a', 'b', 'c'].filter((l) => looks.includes(l)), label = { now: 'Now', a: 'A · comet', b: 'B · bank', c: 'C · plumes' };
  const rows = only.flatMap((skill) => zooms.map((zoom) => `<h2>${skills[skill].title} · zoom ${zoom}</h2><div class=row>${order.map((l) => {
    const m = made.find((x) => x.skill === skill && x.look === l && x.zoom === zoom);
    return `<figure><img src="${m?.file}"><figcaption>${label[l]}${m?.ok ? '' : ' (not staged)'}</figcaption></figure>`;
  }).join('')}</div>`)).join('\n');
  if (!tag) await writeFile(resolve(out, 'index.html'), `<!doctype html><meta charset=utf-8><title>Dash dust</title><style>body{background:#1d1b2a;color:#eee;font:14px sans-serif;margin:16px}.row{display:flex;gap:10px;flex-wrap:wrap}figure{margin:0}img{display:block;max-width:100%}figcaption{padding:4px 0 14px}</style><h1>A dash's dust: Now / A / B / C</h1>${rows}`);
  if (errors.length) console.log(errors.slice(0, 8));
} finally {
  await browser?.close();
  await server.close();
}
