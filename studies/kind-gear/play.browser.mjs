// A whole run with merged gear and skills (`kindUpgrades`) and the other experiments on (merge, random births,
// bosses, Odin's skills), played in the real app by the scripted player of `studies/play` and the mashing hand of
// `studies/merge/masher.ts`: a capture every 30 s of game time and a line of the run's state with the tree children by
// tier, the skills cast and the enemies they struck. `--off` plays the same run with `kindUpgrades` off.
//   node studies/kind-gear/play.browser.mjs <desk|phone> <seed> [minutes] [--off] [--out dir]
// Writes <out>/<device>-s<seed>-<mm.ss>.png, <device>-s<seed>-cards-<n>.png (an offer as the player sees it) and
// <device>-s<seed>.json (the log).
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  device = args[0] ?? 'desk',
  seed = Number(args[1] ?? 5),
  minutes = Number(args[2] ?? 20),
  outAt = args.indexOf('--out'),
  off = args.includes('--off'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/opus-kindgear/play');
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
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(async (off) => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    const exp = await import('/packages/engine/src/experiments.ts');
    exp.setExperiments({ ...exp.experimentDefaults(), merge: true, randomBirth: true, bosses: true, odinSkills: true, kindUpgrades: !off });
    goldfantasy.host.stop();
    window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  }, off);
  const frames = (n, step = 1 / 30) =>
    page.evaluate(({ n, step }) => {
      const { host, app } = goldfantasy;
      for (let i = 0; i < n; i++) {
        const seconds = (window.shotClock += step);
        if (i >= n - 2) host.render(seconds);
        else app.render(host.width, host.height, seconds);
      }
    }, { n, step });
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
    const { startHand } = await import('/studies/merge/masher.ts');
    window.hand = startHand(g.town, 5);
    window.tiers = await import('/packages/engine/src/sprout-merge.ts');
    window.kinds = await import('/packages/engine/src/unit-types.ts');
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    window.fun = {
      perks: await import('/packages/engine/src/odin-perks.ts'),
      enc: await import('/packages/engine/src/town-encounters.ts'),
      area: await import('/packages/engine/src/play-area.ts'),
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      odin: await import('/packages/engine/src/odin-player.ts'),
      offers: [],
      rows: [],
    };
    window.skills = await import('/packages/engine/src/kind-skills.ts');
    window.castCount = {};
    window.seenCast = -1;
    window.player = startPlay(g.town, g);
    window.begun = g.town.time;
  });
  const state = () =>
    page.evaluate(() => {
      const g = goldfantasy.app.gameSession.game, t = g.town, f = window.fun, o = f.odin.odinOf(t);
      let afield = 0, inside = 0;
      for (const m of t.beasts) if (f.enc.enemyAfield(m)) { ++afield; if (f.area.inPlay(t.world, m.position)) ++inside; }
      return {
        at: +((t.time - window.begun) / 60).toFixed(2), level: o.level, health: +o.health.toFixed(2), down: o.downedAt >= 0,
        kids: f.sprouts.sproutCount(t), room: f.sprouts.sproutRoom(t), felled: t.chronicle.monstersSlain, afield, inside,
        buildings: t.placed.filter((b) => b.built() && b.owner !== undefined).length, perks: f.perks.perksOf(t).length,
        tiers: [1, 2, 3].map((n) => t.folk.filter((p) => f.sprouts.isSprout(p) && p.health > 0 && window.tiers.sproutTier(p) === n).length),
        kinds: Object.fromEntries(['worker', 'warrior', 'archer', 'mage', 'breaker'].map((k) => [k, t.folk.filter((p) => f.sprouts.isSprout(p) && p.health > 0 && window.kinds.unitTypeOf(p) === k).length])),
        presses: window.hand.pressed,
        casts: { ...window.castCount }, struck: window.skills.kindSkillTally.struck, blocked: { ...window.skills.kindSkillTally.blocked }, fighting: Math.round(window.skills.kindSkillTally.fighting),
        merged: Object.fromEntries(['worker', 'warrior', 'archer', 'mage', 'breaker'].map((k) => [k, [2, 3].map((n) => t.folk.filter((p) => f.sprouts.isSprout(p) && p.health > 0 && window.kinds.unitTypeOf(p) === k && window.tiers.sproutTier(p) === n).length).join('/')])),
      };
    });
  // Plays `seconds` of game time; stops early, with the offer left open, when `cardsAt` asks for a picture of one.
  const play = (seconds, stopAtOffer) =>
    page.evaluate(({ seconds, stopAtOffer }) => {
      const g = goldfantasy.app.gameSession.game, t = g.town, f = window.fun, until = t.time + seconds;
      while (t.time < until) {
        const offer = f.perks.perkOffer(t);
        if (offer) {
          if (stopAtOffer) return 'offer';
          const before = new Set(f.perks.perksOf(t));
          const ids = offer.cards.map((c) => c.id), n = f.perks.perksOf(t).length;
          window.player.step(0);
          const now = f.perks.perksOf(t);
          f.offers.push({ at: +((t.time - window.begun) / 60).toFixed(2), level: f.odin.odinOf(t).level, cards: ids, took: now.slice(n).join(','), fixed: offer.fixed, had: before.size });
        }
        if (f.odin.odinOf(t).downedAt >= 0) return 'fallen';
        t.advance(0.1);
        for (const c of window.skills.kindCasts(t)) if (c.serial > window.seenCast) {
          window.seenCast = c.serial;
          window.castCount[c.skill] = (window.castCount[c.skill] ?? 0) + 1;
        }
        g.dispatchWork();
        window.player.step(0.1);
        window.hand.step(0.1);
      }
      return 'played';
    }, { seconds, stopAtOffer });
  const rows = [];
  const pad = (n) => String(n).padStart(2, '0');
  const cardShots = new Set([]);
  let fell = false, offersShot = 0;
  for (let half = 1; half <= minutes * 2 && !fell; ++half) {
    // An offer as the player meets it, a few times a run.
    let r = await play(30, false);
    const s = await state();
    if (cardShots.has(half)) {
      const r2 = await play(20, true);
      if (r2 === 'offer') {
        await frames(40);
        await page.screenshot({ path: resolve(out, `${tag}-cards-${++offersShot}.png`) });
      }
    }
    if (r === 'fallen') fell = true;
    await frames(12);
    await page.screenshot({ path: resolve(out, `${tag}-${pad(Math.floor(half / 2))}.${half % 2 ? '30' : '00'}.png`) });
    rows.push(s);
    console.log(tag, JSON.stringify(s));
  }
  if (fell) {
    await page.waitForTimeout(2400);
    await frames(6);
    await page.screenshot({ path: resolve(out, `${tag}-end.png`) });
  }
  const offers = await page.evaluate(() => window.fun.offers);
  await writeFile(resolve(out, `${tag}.json`), JSON.stringify({ rows, offers, errors: errors.slice(0, 10), log: await page.evaluate(() => window.player.log) }, null, 1));
  if (errors.length) console.log('page errors', errors.slice(0, 5));
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
