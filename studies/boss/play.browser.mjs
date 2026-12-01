// The bosses and Odin's automatic skills played in the real app by the scripted player of `studies/play`, who also
// answers a boss as a player would: walks Odin out of a slam's mark aimed at him and sends him at the boss with Act
// between its slams. Captures every 30 s of game time, a boss's slam winding up, its fall, an offer a boss made rare,
// and the skills in flight; a line of the run's state each half minute.
//   node studies/boss/play.browser.mjs <desk|phone> <seed> [minutes] [--out dir] [--prefer=odinskill:ravens,...] [--off]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  device = args[0] ?? 'desk',
  seed = Number(args[1] ?? 5),
  minutes = Number(args[2] ?? 12),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/exp-boss/play'),
  prefer = (args.find((a) => a.startsWith('--prefer='))?.slice(9) ?? 'odinskill:ravens,odinskill:wolves').split(','),
  off = args.includes('--off');
await mkdir(out, { recursive: true });
const touch = device === 'phone',
  viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  tag = `${device}-s${seed}${off ? '-off' : ''}`;
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 }),
    page = await context.newPage(),
    errors = [];
  await context.addInitScript(({ off, prefer }) => {
    localStorage.setItem('midgard.experiments', JSON.stringify({ bosses: !off, odinSkills: !off }));
    globalThis.playPrefer = prefer;
  }, { off, prefer });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n, step = 1 / 30) =>
    page.evaluate(({ n, step }) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const seconds = (window.shotClock += step);
        if (i >= n - 2) host.render(seconds);
        else app.render(host.width, host.height, seconds);
      }
    }, { n, step });
  // The world goes on `seconds` with a frame drawn each tick, so what is in flight is seen mid-way.
  const live = (seconds) =>
    page.evaluate((seconds) => {
      const { host, app } = goldfantasy, g = app.gameSession.game, t = g.town, until = t.time + seconds;
      while (t.time < until) {
        t.advance(1 / 30);
        g.dispatchWork();
        window.player.step(1 / 30);
        app.render(host.width, host.height, (window.shotClock += 1 / 30));
      }
      host.render((window.shotClock += 1 / 30));
    }, seconds);
  const bounds = (id, menu = false) =>
    page.evaluate(({ id, menu }) => {
      const app = goldfantasy.app;
      return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
    }, { id, menu });
  const click = async (id, menu = false) => {
    const r = await bounds(id, menu);
    if (!r) return false;
    if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
    else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await frames(2);
    return true;
  };
  await frames(4);
  for (let i = 0; i < 60 && !(await click('new-game', true)); i++) await frames(10);
  for (let i = 0; i < 120 && !(await page.evaluate(() => !!goldfantasy.app.gameSession?.game?.town)); i++) {
    await page.keyboard.press('Escape');
    await frames(10);
  }
  await frames(30);
  if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game;
    const { startPlay } = await import('/studies/play/player.ts');
    window.fun = {
      perks: await import('/packages/engine/src/odin-perks.ts'),
      enc: await import('/packages/engine/src/town-encounters.ts'),
      area: await import('/packages/engine/src/play-area.ts'),
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      odin: await import('/packages/engine/src/odin-player.ts'),
      act: await import('/packages/engine/src/odin-act.ts'),
      boss: await import('/packages/engine/src/boss-raids.ts'),
      skills: await import('/packages/engine/src/odin-skills.ts'),
      geo: await import('/packages/engine/src/geometry.ts'),
      offers: [],
      bosses: [],
      seenEvent: -1n,
      seenCast: -1,
      shotBoss: new Set(),
    };
    window.player = startPlay(g.town, g);
    window.begun = g.town.time;
  });
  const state = () =>
    page.evaluate(() => {
      const g = goldfantasy.app.gameSession.game, t = g.town, f = window.fun, o = f.odin.odinOf(t);
      let afield = 0;
      for (const m of t.beasts) if (f.enc.enemyAfield(m)) ++afield;
      const boss = f.boss.bossAfield(t);
      return {
        at: +((t.time - window.begun) / 60).toFixed(2), level: o.level, health: +o.health.toFixed(2), down: o.downedAt >= 0,
        kids: f.sprouts.sproutCount(t), felled: t.chronicle.monstersSlain, afield,
        boss: boss ? `${f.boss.bossName(t, boss)} ${Math.round((100 * boss.health) / boss.vigor)}%` : '',
        skills: f.perks.perksOf(t).filter((id) => id.startsWith('odinskill:')).join(' '),
      };
    });
  // Plays `seconds` of game time with the player's answer to a boss; stops early at a moment worth a picture.
  const play = (seconds, want) =>
    page.evaluate(({ seconds, want }) => {
      const g = goldfantasy.app.gameSession.game, t = g.town, f = window.fun, o = f.odin.odinOf(t), until = t.time + seconds;
      while (t.time < until) {
        const offer = f.perks.perkOffer(t);
        if (offer) {
          if (want.boon && t.told.includes(f.boss.bossBoon) && !offer.fixed) return 'boon';
          const ids = offer.cards.map((c) => c.id), n = f.perks.perksOf(t).length;
          window.player.step(0);
          f.offers.push({ at: +((t.time - window.begun) / 60).toFixed(2), cards: ids.map((id, i) => id + (offer.cards[i].rare ? '*' : '')), took: f.perks.perksOf(t).slice(n).join(',') });
        }
        if (o.downedAt >= 0) return 'fallen';
        const boss = f.boss.bossAfield(t);
        t.advance(0.1);
        g.dispatchWork();
        window.player.step(0.1);
        if (boss && boss.health <= 0) {
          f.bosses.push({ name: f.boss.bossName(t, boss), fell: +((t.time - window.begun) / 60).toFixed(2) });
          if (want.fall) return 'bossfell';
        }
        for (const e of t.events) {
          if (e.serial <= f.seenEvent) continue;
          f.seenEvent = e.serial;
          if (!boss || e.creature !== boss.id || e.radius <= 0 || e.duration <= 0) continue;
          // The player walks Odin out of a mark under him, away from the boss.
          if (f.geo.distance(o.position, e.position) <= e.radius + 0.3) {
            const away = Math.atan2(o.position.y - boss.position.y, o.position.x - boss.position.x);
            for (const turn of [0, 0.8, -0.8, 1.6, -1.6, Math.PI]) {
              const goal = t.grid.nearestWalkable({ x: e.position.x + Math.cos(away + turn) * (e.radius + 1.2), y: e.position.y + Math.sin(away + turn) * (e.radius + 1.2) });
              if (f.geo.distance(goal, e.position) > e.radius && f.odin.walkOdin(t, goal)) break;
            }
          }
          if (want.windup && !f.shotBoss.has(boss.id)) {
            f.shotBoss.add(boss.id);
            return 'windup';
          }
        }
        if (boss && boss.windupUntil < 0 && o.downedAt < 0 && f.geo.distance(o.position, boss.position) < 10 && Math.round(t.time * 10) % 10 === 0) {
          const act = f.act.actOn(t, 'monster', boss.id);
          if (act && !(o.ordered && o.foe === boss.id)) f.act.performAct(t, act);
        }
        const casts = f.skills.skillCasts(t);
        for (const c of casts) {
          if (c.serial <= f.seenCast) continue;
          f.seenCast = c.serial;
          if (want.cast && (c.skill === 'spear' || c.skill === 'roots')) return 'cast-' + c.skill;
        }
      }
      return 'played';
    }, { seconds, want });
  const rows = [];
  const pad = (n) => String(n).padStart(2, '0');
  let fell = false, casts = 0, windups = 0, falls = 0, boons = 0;
  const shoot = (name) => page.screenshot({ path: resolve(out, `${tag}-${name}.png`) });
  for (let half = 1; half <= minutes * 2 && !fell; ++half) {
    const goal = (await state()).at + 0.5;
    for (;;) {
      const left = (goal - (await state()).at) * 60;
      if (left <= 0.05) break;
      const r = await play(left, { cast: casts < 4 && half > 10, windup: windups < 3, fall: falls < 2, boon: boons < 2 });
      if (r === 'fallen') { fell = true; break; }
      if (r === 'played') break;
      if (r.startsWith('cast')) { await live(0.2); await shoot(`${r}-${++casts}`); }
      if (r === 'windup' && args.includes('--debug')) console.log(await page.evaluate(() => {
        const g = goldfantasy.app.gameSession.game, t = g.town, f = window.fun, b = f.boss.bossAfield(t), rr = g.renderer, sp = rr?.beasts?.get(b.id);
        return JSON.stringify({ b: [b.position, b.bornAt, b.rank, b.level, b.lair, b.health], o: f.odin.odinOf(t).position, zoom: rr?.view?.zoom, sp: sp && { a: sp.paint.alpha, m: sp.paint.matrix, row: sp.row, seen: sp.seen }, id: b.id, n: rr?.beasts?.size, keys: rr && [...rr.beasts.keys()].sort((x, y) => y - x).slice(0, 5), inTown: t.monsters().includes(b), same: rr?.town === t, rkeys: rr && Object.keys(rr).slice(0, 40) });
      }));
      if (r === 'windup') { await live(1.1); if (args.includes('--debug')) console.log(await page.evaluate(() => { const g = goldfantasy.app.gameSession.game, t = g.town, b = window.fun.boss.bossAfield(t), sp = g.renderer.beasts.get(b.id); return JSON.stringify(sp && { a: sp.paint.alpha, m: sp.paint.matrix, row: sp.row, kids: sp.paint.children?.length }); })); await shoot(`windup-${++windups}`); await live(0.6); await shoot(`slam-${windups}`); }
      if (r === 'bossfell') { await live(0.15); await shoot(`bossfell-${++falls}`); await live(2.6); await shoot(`rattle-${falls}`); }
      if (r === 'boon') { await frames(40); await shoot(`boon-${++boons}`); await page.evaluate(() => window.player.step(0)); }
    }
    const s = await state();
    await frames(12);
    await shoot(`${pad(Math.floor(half / 2))}.${half % 2 ? '30' : '00'}`);
    rows.push(s);
    console.log(tag, JSON.stringify(s));
  }
  const log = await page.evaluate(() => ({ offers: window.fun.offers, bosses: window.fun.bosses }));
  await writeFile(resolve(out, `${tag}.json`), JSON.stringify({ rows, ...log, errors: errors.slice(0, 10) }, null, 1));
  if (errors.length) console.log('page errors', errors.slice(0, 5));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
