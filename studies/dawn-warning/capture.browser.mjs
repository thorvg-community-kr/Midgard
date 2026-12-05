// The night's last seconds before dawn (`dawn-warning.ts`), shot at chosen seconds left and as a strip of frames.
//   node studies/dawn-warning/capture.browser.mjs [--phone] [--out DIR] [--strip]
// Adapted from studies/moments: the game's key moments played in the real app, shot frame by frame: a day's dawn, a step's first dawn (day 4), a day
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
  moment = 'dawn', strip = args.includes('--strip'),
  label = opt('label', 'before'),
  seed = Number(opt('seed', 5)),
  phone = args.includes('--phone'),
  day = Number(opt('day', { dawn: 2, step: 4, held: 4, boss: 2, punch: 4 }[moment] ?? 2)),
  tag = `${moment}${phone ? '-phone' : ''}-${label}`,
  out = resolve(opt('out', 'artifacts/refactor/moments'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-dawnwarn'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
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
  await page.evaluate(() => run((t) => { const o = mod.rounds.roundOutlook(t); return o?.phase === 'night' && o.wait < 32; }, 600));
  const wait = () => page.evaluate(() => mod.rounds.roundOutlook(goldfantasy.app.gameSession.game.town)?.wait ?? -1);
  const marks = strip ? [] : [30, 8, 3];
  let n = 0;
  for (let f = 0; f < 60 * 40; f++) {
    await frames(1);
    await page.evaluate(() => settle());
    const w = await wait();
    if (w < 0 || w > 31) { if (w < 0) break; continue; }
    if (marks.length && w <= marks[0] - 0.05) {
      await page.screenshot({ path: resolve(out, `${tag}-at${marks.shift()}.png`) });
    }
    if (strip && w <= 6.2 && f % 4 === 0) await page.screenshot({ path: resolve(out, `${tag}-f${String(n++).padStart(3, '0')}.png`) });
    if (!marks.length && !strip) break;
  }
  console.log('done', tag, errors.slice(0, 3));
} finally {
  await browser?.close();
  await server.close();
}
