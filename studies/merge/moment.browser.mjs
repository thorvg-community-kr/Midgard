// A merge called and played in the real app (`sprout-merge.ts`): the day jump's dawn with its tree children of each kind,
// the war held off (`town.peace`), the first call of four followed by Odin and frames shot across it from the call to
// the title over the one that stood up, with a line of the state each shot.
//   node studies/merge/moment.browser.mjs [--day 4] [--seed 5] [--zoom 5] [--out DIR] [--phone]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  day = Number(opt('day', 4)),
  seed = Number(opt('seed', 5)),
  zoom = Number(opt('zoom', 5)),
  phone = args.includes('--phone'),
  tag = `day${day}-z${zoom}${phone ? '-phone' : ''}`,
  out = resolve(opt('out', 'artifacts/refactor/merge-moment'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-mergemoment'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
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
  for (let i = 0; i < 60 && !(await page.evaluate(() => goldfantasy.app.current === 'Game')) && !(await click('new-game')); i++) await frames(10);
  for (let i = 0; i < 160 && !(await page.evaluate(() => goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None')); i++) {
    await page.keyboard.press('Escape');
    await frames(10);
  }
  await frames(30);
  if (!phone) await page.mouse.move(viewport.width - 40, 60);
  await page.evaluate(async () => {
    window.mod = {
      merge: await import('/packages/engine/src/sprout-merge.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
      calls: await import('/packages/engine/src/merge-calls.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      odin: await import('/packages/engine/src/odin-identity.ts'),
      guide: await import('/apps/web/src/native/guide-preferences.ts'),
    };
    mod.guide.setGuidePreference('cards', false);
    const t = goldfantasy.app.gameSession.game.town;
    t.peace = true;
    for (const m of t.beasts) if (m.raider) m.health = 0;
  });
  // On until the first call is given, Odin standing where it meets.
  const call = await page.evaluate(() => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    for (let i = 0; i < 60 * 30 && !mod.calls.mergeCalls(t).length; i++) {
      t.advance(1 / 60);
      g.dispatchWork();
      while (mod.perks.pendingPerks(t) && mod.perks.perkOffer(t) && mod.perks.takeOffered(t, 0));
    }
    const c = mod.calls.mergeCalls(t)[0];
    if (!c) return null;
    const o = mod.odin.odinOf(t);
    o.position = t.grid.nearestWalkable({ x: c.spot.x + 2.6, y: c.spot.y + 2.6 });
    const shown = mod.geometry.project(o.position.x, o.position.y);
    [g.camera.x, g.camera.y] = [shown.x, shown.y];
    o.path = [];
    window.calledAt = window.shotClock;
    window.worldAt = c.calledAt;
    return { kind: c.kind, tier: c.tier, spread: Math.max(...c.three.map((id) => Math.hypot(t.person(id).position.x - c.spot.x, t.person(id).position.y - c.spot.y))) };
  });
  if (!call) throw Error('no call was given');
  await page.evaluate((zoom) => { const g = goldfantasy.app.gameSession.game; g.camera.zoom = zoom; g.zoomGoal = zoom; }, zoom);
  console.log(tag, 'called', JSON.stringify(call));
  const state = (label) =>
    page.evaluate((label) => {
      const t = goldfantasy.app.gameSession.game.town, c = mod.calls.mergeCalls(t)[0], m = mod.merge.recentMerges(t).at(-1);
      return {
        label, world: +(t.time - window.worldAt).toFixed(2),
        ring: c ? (c.ringAt < 0 ? -1 : +(t.time - c.ringAt).toFixed(2)) : null,
        merged: m ? +(t.time - m.at).toFixed(2) : null,
        notice: t.notices?.at?.(-1) ?? null,
      };
    }, label);
  const rows = [];
  let shot = 0, ringSeen = -1, mergedSeen = -1;
  // Shots: the call, mid-run; then from the ring closing: the ring, the rise, the fold; then from the fold: the run in,
  // the stand and hop, the title.
  const plan = [['call', 0.05, 'call'], ['running', 0.8, 'call']],
    ringPlan = [['ring', 0.1], ['rise', 0.6], ['rising', 0.85]],
    foldPlan = [['fold', 0.12], ['stand', 0.4], ['hop', 0.7], ['title', 1.3], ['after', 2.2]];
  for (let f = 0; f < 60 * 20; f++) {
    await frames(1);
    const s = await state('');
    const now = await page.evaluate(() => window.shotClock - window.calledAt);
    if (s.ring !== null && s.ring >= 0 && ringSeen < 0) ringSeen = now;
    if (s.merged !== null && mergedSeen < 0) mergedSeen = now;
    let name = null;
    if (shot < plan.length && now >= plan[shot][1] && ringSeen < 0) name = plan[shot++][0];
    else if (ringSeen >= 0 && ringPlan.length && now - ringSeen >= ringPlan[0][1] && mergedSeen < 0) name = ringPlan.shift()[0];
    else if (mergedSeen >= 0 && foldPlan.length && now - mergedSeen >= foldPlan[0][1]) name = foldPlan.shift()[0];
    if (name) {
      await page.screenshot({ path: resolve(out, `${tag}-${String(rows.length).padStart(2, '0')}-${name}.png`) });
      s.label = name;
      s.clock = +now.toFixed(2);
      rows.push(s);
      console.log(tag, JSON.stringify(s));
    }
    if (mergedSeen >= 0 && !foldPlan.length) break;
  }
  await writeFile(resolve(out, `${tag}.json`), JSON.stringify({ call, rows, errors: errors.slice(0, 10) }, null, 1));
  if (errors.length) console.log('errors', errors.slice(0, 5));
} finally {
  await browser?.close();
  await server.close();
}
