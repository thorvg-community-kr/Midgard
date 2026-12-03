// The game's key moments played in the real app, shot frame by frame: a day's dawn, a step's first dawn (day 4), a day
// held, a boss coming into view and a large group meeting the formation. Each run writes PNGs `<moment>-<label>-tNN.png`
// and a JSON of the state at each shot.
//   node studies/moments/capture.browser.mjs --moment dawn|step|held|boss|punch [--label before] [--phone] [--seed 5] [--out DIR]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  moment = opt('moment', 'dawn'),
  label = opt('label', 'before'),
  seed = Number(opt('seed', 5)),
  phone = args.includes('--phone'),
  day = Number(opt('day', { dawn: 2, step: 4, held: 4, boss: 2, punch: 4 }[moment] ?? 2)),
  tag = `${moment}${phone ? '-phone' : ''}-${label}`,
  out = resolve(opt('out', 'artifacts/refactor/moments'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-moments'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: phone, deviceScaleFactor: 1 }),
    page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}&day=${day}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.shotClock = 0; });
  const frames = (n, step = 1 / 60) =>
    page.evaluate(({ n, step }) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const t = (window.shotClock += step);
        if (i >= n - 1) host.render(t);
        else app.render(host.width, host.height, t);
      }
    }, { n, step });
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
  await frames(30);
  if (!phone) await page.mouse.move(viewport.width - 40, 60);
  await page.evaluate(async () => {
    window.mod = {
      boss: await import('/packages/engine/src/boss-raids.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      odin: await import('/packages/engine/src/odin-identity.ts'),
      rounds: await import('/packages/engine/src/raid-rounds.ts'),
      roles: await import('/packages/engine/src/night-roles.ts'),
      paint: await import('/packages/engine/src/formation-paint.ts').catch(() => null),
    };
    // Every level's choice taken at once and Odin kept whole, so nothing of the run interrupts a moment.
    window.settle = () => {
      const t = goldfantasy.app.gameSession.game.town, o = mod.odin.odinOf(t);
      o.health = 1;
      while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t) && mod.perks.takeOffered(t, 0));
    };
    // The world on by ticks alone (no frames) while `until` is false, at most `most` seconds.
    window.run = (until, most) => {
      const g = goldfantasy.app.gameSession.game, t = g.town;
      for (let i = 0; i < 60 * most && !until(t); i++) {
        t.advance(1 / 60);
        g.dispatchWork();
        settle();
      }
      return until(t);
    };
  });
  const outlook = () => page.evaluate(() => { const o = mod.rounds.roundOutlook(goldfantasy.app.gameSession.game.town); return o && { ...o }; });
  // Moves the world to just before the moment; returns the frame clock's zero.
  if (moment === 'dawn' || moment === 'step' || moment === 'punch') {
    const ok = await page.evaluate(() => run((t) => { const o = mod.rounds.roundOutlook(t); return o?.phase === 'night' && o.wait < 0.6; }, 400));
    if (!ok) throw Error('no dawn came: ' + JSON.stringify(await outlook()));
    if (moment === 'punch') {
      // Every fighter placed in a line a little way from Odin toward the way in, then the battle on by ticks
      // until the horde nearly stands at it in strength; the frames see it arrive.
      const near = await page.evaluate(async () => {
        const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t),
          area = (await import('/packages/engine/src/play-area.ts')).playArea(t.world),
          kinds = await import('/packages/engine/src/unit-types.ts'),
          gate = area.entries[area.way]?.gate ?? { x: o.position.x, y: o.position.y - 10 },
          dx = gate.x - o.position.x, dy = gate.y - o.position.y, len = Math.hypot(dx, dy) || 1,
          mid = { x: o.position.x + dx * 0.15, y: o.position.y + dy * 0.15 }, side = { x: -dy / len, y: dx / len };
        for (const kind of ['warrior', 'archer', 'mage']) {
          const units = t.folk.filter((p) => p.health > 0 && kinds.unitTypeOf(p) === kind), places = new Map(), back = kind === 'warrior' ? 0 : -1;
          units.forEach((p, i) => places.set(p.id, t.grid.nearestWalkable({ x: mid.x + side.x * (i - units.length / 2) * 0.6 + (dx / len) * back, y: mid.y + side.y * (i - units.length / 2) * 0.6 + (dy / len) * back })));
          mod.roles.setKindPlaces(t, kind, places);
        }
        const crowd = (t) => {
          const placed = mod.roles.slotsOf(t).flatMap((s) => (s.unit >= 0 && t.person(s.unit)?.health > 0 ? [t.person(s.unit).position] : []));
          return t.beasts.filter((m) => m.raider && m.health > 0 && placed.some((a) => Math.hypot(a.x - m.position.x, a.y - m.position.y) <= 1.6)).length;
        };
        run((t) => mod.rounds.roundOutlook(t)?.phase === 'round', 10);
        return run((t) => crowd(t) >= 11, 120) ? crowd(t) : -1;
      });
      console.log('crowd at the line', near);
    }
  } else if (moment === 'held') {
    // Into the day, a few seconds of its battle, then on to dusk; at dusk the field is cleared so the day is held.
    // The dawn is drawn, so the day's counts are seen from its start.
    await page.evaluate(() => run((t) => mod.rounds.roundOutlook(t)?.phase === 'round', 400));
    await frames(3);
    const ok = await page.evaluate(() => {
      const atDusk = run((t) => mod.rounds.roundOutlook(t)?.phase === 'dusk', 600);
      const t = goldfantasy.app.gameSession.game.town, o = mod.odin.odinOf(t);
      for (const m of t.beasts) if (m.raider && m.health > 0) t.hurtCreature(m, m.health + 1, o);
      return atDusk;
    });
    if (!ok) throw Error('no dusk came: ' + JSON.stringify(await outlook()));
  } else if (moment === 'boss') {
    const ok = await page.evaluate(() => run((t) => !!mod.boss.bossAfield(t), 600));
    if (!ok) throw Error('no boss came');
    // Kept out of view a beat, then brought to the edge of the view, walking in.
    await page.evaluate(() => {
      const t = goldfantasy.app.gameSession.game.town, o = mod.odin.odinOf(t), b = mod.boss.bossAfield(t);
      b.position = t.grid.nearestWalkable({ x: o.position.x + 30, y: o.position.y - 30 });
      b.path = [];
    });
    await frames(20);
  }
  await frames(10);
  await page.evaluate(() => settle());
  if (moment === 'boss')
    await page.evaluate(() => {
      const t = goldfantasy.app.gameSession.game.town, o = mod.odin.odinOf(t), b = mod.boss.bossAfield(t);
      b.position = t.grid.nearestWalkable({ x: o.position.x + 5, y: o.position.y - 4 });
      b.path = [];
    });
  if (moment === 'punch') {
    // Frames until the kick begins (a run before it has none: shots from the same frames).
    await page.evaluate(async () => { mod.day = await import('/apps/web/src/native/day-moments.ts').catch(() => null); });
    for (let i = 0; i < 600; i++) {
      await frames(1);
      if (await page.evaluate(() => (mod.day?.punchZoom(goldfantasy.app.gameSession.game) ?? 1) > 1)) break;
      if (label === 'before' && i >= 30) break;
    }
  }
  await page.evaluate(() => { window.zeroAt = window.shotClock; });
  const state = () =>
    page.evaluate(() => {
      const app = goldfantasy.app.gameSession.game, t = app.town, o = mod.rounds.roundOutlook(t);
      return {
        clock: +(window.shotClock - window.zeroAt).toFixed(2), world: +t.time.toFixed(2), phase: o?.phase, round: o?.round,
        since: o && +o.since.toFixed(2), cleared: o && +o.cleared.toFixed(2), zoom: +app.camera.zoom.toFixed(3),
        cam: [+app.camera.x.toFixed(1), +app.camera.y.toFixed(1)], raiders: t.beasts.filter((m) => m.raider && m.health > 0).length,
        felled: t.chronicle.monstersSlain, paused: app.paused, kick: +(mod.day?.punchZoom(app) ?? 1).toFixed(4),
      };
    });
  const shots = {
    dawn: [0.2, 0.5, 0.8, 1.2, 1.7, 2.2, 2.8, 3.4],
    step: [0.2, 0.5, 0.9, 1.4, 2.0, 2.6, 3.2, 3.8],
    held: [0.1, 0.4, 0.8, 1.3, 2.0, 2.8, 3.6, 4.4],
    boss: [0.05, 0.3, 0.6, 0.9, 1.3, 1.7, 2.1, 2.6],
    punch: [0.02, 0.06, 0.1, 0.2, 0.35, 0.6],
  }[moment];
  const rows = [];
  let shot = 0;
  for (let f = 0; f < 60 * 8 && shot < shots.length; f++) {
    await frames(1);
    const s = await state();
    if (s.clock >= shots[shot]) {
      const name = `t${shots[shot].toFixed(2)}`;
      ++shot;
      await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) });
      rows.push({ name, ...s });
      console.log(tag, name, JSON.stringify(s));
    }
    await page.evaluate(() => settle());
  }
  await writeFile(resolve(out, `${tag}.json`), JSON.stringify({ rows, errors: errors.slice(0, 10) }, null, 1));
  if (errors.length) console.log('errors', errors.slice(0, 5));
} finally {
  await browser?.close();
  await server.close();
}
