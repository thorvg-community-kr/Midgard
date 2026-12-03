// The names tree children are born as, floated over them as they stand up (`combat-text.ts` births): the day jump's
// dawn, the war held off, Odin beside a tree; each kind given life in turn, three a tree and some born a rank up, frames
// shot across the stand-up and the rise.
//   node studies/birth-names/shot.browser.mjs [--day 4] [--seed 5] [--zoom 4] [--locale KR] [--out DIR] [--phone]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; },
  day = Number(opt('day', 4)),
  seed = Number(opt('seed', 5)),
  zoom = Number(opt('zoom', 4)),
  locale = opt('locale', 'EN'),
  phone = args.includes('--phone'),
  tag = `${locale}-z${zoom}${phone ? '-phone' : ''}`,
  out = resolve(opt('out', 'artifacts/refactor/birth-names'));
await mkdir(out, { recursive: true });
const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-birthnames'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, hasTouch: phone, deviceScaleFactor: 1 }),
    page = await (async () => {
      if (locale === 'KR') await context.addInitScript(() => localStorage.setItem('midgard.locale', 'KR'));
      return context.newPage();
    })(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}&day=${day}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  const failed = await page.evaluate(() => document.querySelector('#startup-error')?.textContent);
  if (failed) throw Error(failed + errors.join('\n'));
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
  await page.evaluate(async ({ locale, zoom }) => {
    window.mod = {
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      types: await import('/packages/engine/src/unit-types.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      exp: await import('/packages/engine/src/experiments.ts'),
      map: await import('/packages/engine/src/world-map.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
      loc: await import('/packages/localization/src/locale.ts'),
      guide: await import('/apps/web/src/native/guide-preferences.ts'),
    };
    mod.guide.setGuidePreference('cards', false);
    mod.exp.setExperiments({ ...mod.exp.currentExperiments(), randomBirth: false });
    const g = goldfantasy.app.gameSession.game, t = g.town;
    t.peace = true;
    for (const m of t.beasts) if (m.raider) m.health = 0;
    // Three a tree, and some born a rank up.
    t.told.push('perk:life:more', 'perk:life:more', 'perk:units:born-2', 'perk:units:born-2', 'perk:units:born-2');
    for (const id of ['warrior', 'archer', 'mage']) if (!t.told.includes(`perk:type:${id}`)) t.told.push(`perk:type:${id}`);
    mod.perks.refreshPerks(t);
    g.camera.zoom = zoom; g.zoomGoal = zoom;
  }, { locale, zoom });
  for (const type of ['warrior', 'archer', 'mage', 'worker']) {
    const ok = await page.evaluate((type) => {
      const g = goldfantasy.app.gameSession.game, t = g.town, odin = t.folk[0], w = t.world.width();
      mod.types.toggleType(t, type);
      odin.purse = 0;
      // Room for three: the farthest tree children step out of the count.
      const others = t.folk.filter((p) => mod.sprouts.isSprout(p) && p.health > 0).sort((a, b) => Math.hypot(b.position.x - odin.position.x, b.position.y - odin.position.y) - Math.hypot(a.position.x - odin.position.x, a.position.y - odin.position.y));
      for (const p of others.slice(0, 3)) p.health = 0;
      let best = null, gap = 1e9;
      for (let y = 0; y < t.world.height(); ++y) for (let x = 0; x < w; ++x) {
        const n = t.world.at(x, y).trees;
        if (!n || !mod.sprouts.canGiveLife(t, y * w + x)) continue;
        const f = mod.map.treePosition(t.world, x, y, n - 1), d = Math.hypot(f.x - odin.position.x, f.y - odin.position.y);
        if (d < gap) [best, gap] = [{ cell: y * w + x, foot: f }, d];
      }
      if (!best) return false;
      odin.position = t.grid.nearestWalkable({ x: best.foot.x + 0.5, y: best.foot.y + 0.4 });
      odin.path = [];
      const shown = mod.geometry.project(best.foot.x, best.foot.y);
      [g.camera.x, g.camera.y] = [shown.x, shown.y - 20];
      if (!mod.sprouts.beginGiveLife(t, best.cell)) return false;
      t.giving.pending = 4;
      window.wakeFrom = t.timberEvents.length;
      return true;
    }, type);
    if (!ok) { console.log(tag, type, 'no tree'); continue; }
    // Until the wake, then shots across the stand-up and the names' rise.
    for (let i = 0; i < 60 && !(await page.evaluate(() => goldfantasy.app.gameSession.game.town.timberEvents.slice(window.wakeFrom).some((e) => e.born))); i++) await frames(1);
    const born = await page.evaluate(() => {
      const t = goldfantasy.app.gameSession.game.town, e = t.timberEvents.slice(window.wakeFrom).find((e) => e.born);
      if (!e) return { giving: t.giving, events: t.timberEvents.slice(window.wakeFrom).map((e) => e.kind) };
      return e.born.map((id) => ({ id, type: mod.types.unitTypeOf(t.person(id)), tier: t.person(id).level }));
    });
    console.log(tag, type, JSON.stringify(born));
    if (!Array.isArray(born)) continue;
    let at = 0;
    for (const [name, when] of [['stand', 0.75], ['rise', 1.15], ['late', 1.9]]) {
      await frames(Math.round((when - at) * 60));
      at = when;
      await page.screenshot({ path: resolve(out, `${tag}-${type}-${name}.png`) });
    }
    await frames(90);
  }
  if (errors.length) console.log('errors', errors.slice(0, 5));
} finally {
  await browser?.close();
  await server.close();
}
