// The opening choice and the Æsir in the real app (`aesir.ts`, `aesir-heroes.ts`): a new game's first cards, then the
// day jump to day 3 with its boss felled and the Æsir's offer, a god taken and seen fighting, and the day jump to day 6
// with its upgrade offer. Shots and a line of state each.
//   node studies/aesir/capture.browser.mjs [--seed 5] [--god thor] [--out DIR] [--phone]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  seed = Number(opt('seed', 5)),
  god = opt('god', 'thor'),
  phone = args.includes('--phone'),
  only = opt('only', 'opening,day3,day6').split(','),
  out = resolve(opt('out', 'artifacts/refactor/aesir'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-aesir'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const log = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const run = async (day, name, steps) => {
    const context = await browser.newContext({ viewport, hasTouch: phone, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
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
    if (!phone) await page.mouse.move(viewport.width - 40, 60);
    await page.evaluate(async () => {
      window.mod = {
        boss: await import('/packages/engine/src/boss-raids.ts'),
        perks: await import('/packages/engine/src/odin-perks.ts'),
        odin: await import('/packages/engine/src/odin-identity.ts'),
        aesir: await import('/packages/engine/src/aesir.ts'),
        heroes: await import('/packages/engine/src/aesir-heroes.ts'),
        hud: await import('/apps/web/src/native/odin-perk-hud.ts'),
        moment: await import('/apps/web/src/native/boss-fall-moment.ts'),
      };
    });
    const state = () => page.evaluate(() => {
      const app = goldfantasy.app.gameSession.game, t = app.town, o = mod.odin.odinOf(t), offer = mod.perks.perkOffer(t);
      return { time: +t.time.toFixed(1), level: o.level, offer: offer?.kind, cards: offer?.cards.map((c) => c.id), open: mod.hud.perkCardsOpen(app),
        heroes: mod.heroes.heroesOf(t).map((h) => [h.id, +h.health.toFixed(2)]), felled: t.chronicle.monstersSlain, told: t.told.filter((e) => e.startsWith('aesir') || e.startsWith('boss-day')) };
    });
    const shot = async (label) => {
      await page.screenshot({ path: resolve(out, `${name}-${label}.png`) });
      const s = await state();
      log.push({ shot: `${name}-${label}`, ...s });
      console.log(name, label, JSON.stringify(s));
    };
    await steps({ page, frames, click, shot, state });
    if (errors.length) console.log(name, 'errors', errors.slice(0, 5));
    log.push({ run: name, errors: errors.slice(0, 5) });
    await context.close();
  };
  // Takes every level's choice at once and keeps Odin whole, the world going on `seconds` at most until `until` holds.
  const advance = (page, seconds, until) => page.evaluate(({ seconds, until }) => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t), done = new Function('t', 'mod', `return ${until}`);
    for (let i = 0; i < 60 * seconds && !done(t, mod); i++) {
      t.advance(1 / 60);
      g.dispatchWork();
      o.health = 1;
      while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t)?.kind === 'level' && mod.perks.takeOffered(t, 0));
    }
    return done(t, mod);
  }, { seconds, until });
  const fellBoss = (page) => page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t), b = mod.boss.bossAfield(t);
    b.position = t.grid.nearestWalkable({ x: o.position.x + 3, y: o.position.y - 2 });
    t.hurtCreature(b, b.health + 1, o);
  });
  /** Waits through the boss's moment and its level cards (taken at once) until the Æsir's cards stand dealt. */
  const toAesirCards = async (frames, page) => {
    for (let i = 0; i < 60 * 14; i++) {
      await frames(2);
      const s = await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town, o = mod.perks.perkOffer(t); return { kind: o?.kind, open: mod.hud.perkCardsOpen(goldfantasy.app.gameSession.game) }; });
      if (s.kind === 'level' && s.open) await page.evaluate(() => mod.hud.perkCardsKey(goldfantasy.app.gameSession.game, '1'));
      if (s.kind === 'aesir' && s.open) return true;
    }
    console.log('no cards', JSON.stringify(await page.evaluate(() => { const g = goldfantasy.app.gameSession.game, t = g.town;
      return { told: t.told.filter((e) => /^(aesir|boss-day|round)/.test(e)), pending: mod.perks.pendingPerks(t), kind: mod.perks.perkOffer(t)?.kind, open: mod.hud.perkCardsOpen(g), holds: mod.moment.bossFallHolds(g), paused: g.paused, boss: !!mod.boss.bossAfield(t) }; })));
    return false;
  };
  /** The cards are dealt on the interface's wall clock: frames over a second and a half of it. */
  const settle = async (page, frames) => { for (let i = 0; i < 8; i++) { await page.waitForTimeout(200); await frames(6); } };
  const pick = async (page, frames, click, want) => {
    await settle(page, frames);
    const i = await page.evaluate((want) => mod.perks.perkOffer(goldfantasy.app.gameSession.game.town).cards.findIndex((c) => c.id.includes(want)), want);
    if (!(await click(`perk-cards/card-${Math.max(0, i)}/take`)))
      await page.evaluate((i) => mod.hud.perkCardsKey(goldfantasy.app.gameSession.game, String(i + 1)), Math.max(0, i));
    await settle(page, frames);
  };
  const zoom = (page, z) => page.evaluate((z) => goldfantasy.app.gameSession.property('zoom', z), z);

  if (only.includes('opening'))
    await run(1, 'opening', async ({ page, frames, shot }) => {
      for (let i = 0; i < 60 && !(await page.evaluate(() => mod.hud.perkCardsOpen(goldfantasy.app.gameSession.game))); i++) await frames(10);
      await frames(60);
      await shot('cards');
      await page.evaluate(() => mod.hud.perkCardsKey(goldfantasy.app.gameSession.game, '1'));
      await frames(60);
      await shot('after');
    });
  if (only.includes('day3'))
    await run(3, 'day3', async ({ page, frames, click, shot }) => {
      await frames(60 * 6);
      if (!(await advance(page, 300, '!!mod.boss.bossAfield(t)'))) throw Error('no boss came');
      await fellBoss(page);
      if (!(await toAesirCards(frames, page))) throw Error('no offer of the Æsir');
      await settle(page, frames);
      await shot('offer');
      await pick(page, frames, click, god);
      await shot('taken');
      // On to the next day's battle, then the god among the horde, close in.
      await advance(page, 200, 'mod.heroes.heroesOf(t).length && t.beasts.filter((m) => m.raider && m.health > 0).length > 30');
      await page.evaluate(() => {
        const t = goldfantasy.app.gameSession.game.town, o = mod.odin.odinOf(t);
        let k = 0;
        for (const m of t.beasts) if (m.raider && m.health > 0 && k++ < 40) { m.position = t.grid.nearestWalkable({ x: o.position.x + 1.5 + (k % 8) * 0.7, y: o.position.y - 3 + Math.floor(k / 8) * 0.8 }); m.path = []; }
      });
      await zoom(page, Number(opt('zoom', 5)));
      for (let i = 0; i < 4; i++) {
        await frames(40);
        await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; mod.odin.odinOf(t).health = 1; });
        await shot(`fight-${i}`);
      }
    });
  if (only.includes('day6'))
    await run(6, 'day6', async ({ page, frames, click, shot }) => {
      await frames(60 * 6);
      // The day jump past day 3 brings its offer at once: a god is taken, then day 6's boss.
      if (await toAesirCards(frames, page)) await pick(page, frames, click, god);
      if (!(await advance(page, 400, '!!mod.boss.bossAfield(t)'))) throw Error('no boss came');
      await fellBoss(page);
      if (!(await toAesirCards(frames, page))) throw Error('no upgrade offer');
      await settle(page, frames);
      await shot('upgrade');
    });
} finally {
  await writeFile(resolve(out, 'log.json'), JSON.stringify(log, null, 1));
  await browser?.close();
  await server.close();
}
