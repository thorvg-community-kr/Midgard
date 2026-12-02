// A boss's fall played in the real app (`boss-fall-moment.ts`): the day jump's boss day, the boss brought before Odin
// and felled, then frames shot across the moment and the deal of its held levels, with a line of the state each shot.
//   node studies/boss-fall/capture.browser.mjs [--day 2] [--seed 5] [--out DIR] [--phone] [--skip]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  day = Number(opt('day', 2)),
  seed = Number(opt('seed', 5)),
  phone = args.includes('--phone'),
  skip = args.includes('--skip'),
  tag = `day${day}${phone ? '-phone' : ''}${skip ? '-skip' : ''}`,
  out = resolve(opt('out', 'artifacts/refactor/boss-fall'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-bossfall'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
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
      moment: await import('/apps/web/src/native/boss-fall-moment.ts'),
      hud: await import('/apps/web/src/native/odin-perk-hud.ts'),
    };
  });
  // The world on to the boss, every choice taken at once, Odin kept whole.
  const reached = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t);
    for (let i = 0; i < 60 * 240 && !mod.boss.bossAfield(t); i++) {
      t.advance(1 / 60);
      g.dispatchWork();
      o.health = 1;
      while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t) && mod.perks.takeOffered(t, 0));
    }
    return !!mod.boss.bossAfield(t);
  });
  if (!reached) throw Error('no boss came');
  // Brought before Odin, a few frames drawn so it is seen and known.
  await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t), b = mod.boss.bossAfield(t);
    b.position = t.grid.nearestWalkable({ x: o.position.x + 3.5, y: o.position.y - 2.5 });
    b.path = [];
    // Raiders round the field so the crumble is seen.
    let k = 0;
    for (const m of t.beasts) if (m.raider && m.health > 0 && m !== b && k++ < 60) m.position = t.grid.nearestWalkable({ x: o.position.x + 2 + (k % 10) * 0.9 - 4, y: o.position.y - 6 + Math.floor(k / 10) * 1.1 });
    while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t) && mod.perks.takeOffered(t, 0));
  });
  for (let i = 0; i < 6; i++) {
    await frames(10);
    await page.evaluate(() => { const t = goldfantasy.app.gameSession.game.town; mod.odin.odinOf(t).health = 1; while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t) && mod.perks.takeOffered(t, 0)); });
  }
  const state = (label) =>
    page.evaluate((label) => {
      const app = goldfantasy.app.gameSession.game, t = app.town, o = mod.odin.odinOf(t);
      return {
        label, clock: +(window.shotClock - window.fellAt).toFixed(2), world: +(t.time - window.worldAt).toFixed(2), level: o.level,
        pending: mod.perks.pendingPerks(t), cards: mod.hud.perkCardsOpen(app), holds: mod.moment.bossFallHolds(app),
        pace: +mod.moment.bossFallPace(app).toFixed(2), raiders: t.beasts.filter((m) => m.raider && m.health > 0).length,
        paused: app.paused,
      };
    }, label);
  const before = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = mod.odin.odinOf(t), b = mod.boss.bossAfield(t);
    window.fellAt = window.shotClock;
    window.worldAt = t.time;
    const name = mod.boss.bossName(t, b);
    t.hurtCreature(b, b.health + 1, o);
    return { name, level: o.level };
  });
  console.log(tag, 'felled', JSON.stringify(before));
  const rows = [];
  const shots = [0.05, 0.12, 0.3, 0.6, 0.9, 1.3, 1.8, 2.4, 3.0, 3.6, 4.2];
  let shot = 0, cardsSeen = 0, opened = false, cardsAt = 0;
  for (let f = 0; f < 60 * 9; f++) {
    await frames(1);
    const t = await page.evaluate(() => window.shotClock - window.fellAt);
    if (skip && f === 30) { if (args.includes('--esc')) await page.evaluate(async () => { const { emptyEvent } = await import('/apps/web/src/native/application-contracts.ts'), { Key } = await import('/packages/native-ui/src/index.ts'), e = emptyEvent('KeyDown'); e.key = Key.Escape; e.text = 'escape'; goldfantasy.app.event(e); }); else await page.mouse.click(viewport.width / 2, viewport.height * 0.6); }
    const s = await state('');
    if (s.cards && !opened) { opened = true; cardsSeen = 0; cardsAt = t; console.log(tag, 'cards open at', t.toFixed(2)); }
    const due = shot < shots.length && t >= shots[shot];
    const cardShot = opened && cardsSeen < 3 && [0.15, 0.5, 1.0][cardsSeen] <= t - cardsAt;
    if (due || cardShot) {
      const name = due ? `t${shots[shot].toFixed(2)}` : `cards-${cardsSeen}`;
      if (due) ++shot; else ++cardsSeen;
      await page.screenshot({ path: resolve(out, `${tag}-${name}.png`) });
      s.label = name;
      rows.push(s);
      console.log(tag, JSON.stringify(s));
    }
    if (opened && cardsSeen >= 3) break;
  }
  await writeFile(resolve(out, `${tag}.json`), JSON.stringify({ before, rows, errors: errors.slice(0, 10) }, null, 1));
  if (errors.length) console.log('errors', errors.slice(0, 5));
} finally {
  await browser?.close();
  await server.close();
}
