// Builders at a site that lacks wood and stone, in the real app: twelve tree children, a watchtower staked by the camp,
// empty stores. Frames every few seconds of game time show them go out to gather and come back, never standing.
// `node studies/nowait/capture.browser.mjs`; writes artifacts/refactor/opus-nowait/capture/.
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve('artifacts/refactor/opus-nowait/capture');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1000, height: 640 }, deviceScaleFactor: 1 });
  const page = await context.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.playClock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n) =>
    page.evaluate((n) => {
      for (let i = 0; i < n; i++) goldfantasy.host.render((window.playClock += 0.16));
    }, n);
  const click = async (id, menu = false) => {
    const r = await page.evaluate(({ id, menu }) => {
      const app = goldfantasy.app;
      return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
    }, { id, menu });
    if (!r) return false;
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await frames(2);
    return true;
  };
  await frames(4);
  await click('new-game', true);
  await frames(8);
  await page.keyboard.press('Escape');
  await frames(30);
  await page.mouse.move(980, 120);
  for (let i = 0; i < 8 && (await click('guide-card/ok')); i++);
  const setup = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game,
      t = g.town;
    const { Structure } = await import('/packages/engine/src/building-catalog.ts');
    const { Activity } = await import('/packages/engine/src/person.ts');
    const { makeSprout, TreeSpecies } = await import('/packages/engine/src/sprouts.ts');
    const { setShare } = await import('/packages/engine/src/odin-band.ts');
    const { setInvasionDials } = await import('/packages/engine/src/raid-progression.ts');
    const { point } = await import('/packages/engine/src/geometry.ts');
    setInvasionDials({ stream: false });
    const odin = t.folk[0];
    t.place(Structure.Camp, t.world.camp(), 0);
    const camp = t.placed.at(-1);
    camp.progress = 1;
    ++t.changes;
    const stock = t.stock(camp.village);
    stock.wood = stock.stone = 0;
    for (let i = 0; i < 12; ++i)
      makeSprout(t, TreeSpecies.GreenFir, t.grid.nearestWalkable(point(odin.position.x + 1 + (i % 3) * 0.5, odin.position.y + Math.floor(i / 3) * 0.5)));
    setShare(t, 0);
    let tower = null;
    for (let ring = 4; ring < 9 && !tower; ++ring)
      for (let k = 0; k < 12 && !tower; ++k)
        if (t.place(Structure.Watchtower, t.grid.nearestWalkable(point(camp.center.x + ring * Math.cos(k / 2), camp.center.y + ring * Math.sin(k / 2))), 0))
          tower = t.placed.at(-1);
    g.queueWork(Activity.Building, tower.id);
    odin.position = t.grid.nearestWalkable(point((camp.center.x + tower.center.x) / 2, (camp.center.y + tower.center.y) / 2));
    g.camera.zoom = 1.1;
    window.scene = { tower: tower.id, begun: t.time };
    return { tower: tower.id };
  });
  // Steps the game by `seconds` the way the page does, then reports what the builders are about.
  const advance = (seconds) =>
    page.evaluate(async (seconds) => {
      const g = goldfantasy.app.gameSession.game,
        t = g.town;
      const { Activity } = await import('/packages/engine/src/person.ts');
      const { noteOdinInput } = await import('/packages/engine/src/odin-on-his-own.ts');
      const { emptyHanded } = await import('/packages/engine/src/construction-work.ts');
      for (let i = 0; i < seconds * 10; ++i) {
        noteOdinInput(t);
        t.advance(0.1);
        g.dispatchWork();
        // Ticks a unit spends walking to the site with nothing to build with.
        for (const p of t.folk)
          if (p.task === Activity.Building && p.moving() && [Activity.Moving, Activity.Building].includes(p.activity) && emptyHanded(t, p, Activity.Building, p.taskSite))
            window.scene.empty = (window.scene.empty ?? 0) + 0.1;
      }
      const tower = t.building(window.scene.tower),
        tally = {};
      for (const p of t.folk.slice(1)) {
        const k = Activity[p.activity] + (p.task === Activity.Building ? ' (site)' : '');
        tally[k] = (tally[k] ?? 0) + 1;
      }
      return {
        at: Math.round(t.time - window.scene.begun),
        wood: tower.materials.delivered.wood,
        stone: tower.materials.delivered.stone,
        progress: Math.round(tower.progress * 100),
        empty: (window.scene.empty ?? 0).toFixed(1),
        tally: Object.entries(tally).map(([k, n]) => `${n} ${k}`).join(', '),
      };
    }, seconds);
  for (const step of [0, 12, 15, 15, 10, 10, 15, 15, 20, 20, 20]) {
    const state = await advance(step);
    await frames(6);
    for (let i = 0; i < 8 && (await click('guide-card/ok')); i++);
    await frames(6);
    const file = `t${String(state.at).padStart(3, '0')}.png`;
    await page.screenshot({ path: resolve(out, file) });
    shots.push({ file, label: `${state.at} s: tower wood ${state.wood}/18, stone ${state.stone}/8, built ${state.progress}%. Walking to it empty-handed so far: ${state.empty} unit-s. ${state.tally}` });
    if (state.progress >= 100) break;
  }
  if (errors.length) console.log('errors', errors);
  await context.close();
  const cells = [];
  for (const s of shots) {
    const data = (await readFile(resolve(out, s.file))).toString('base64');
    cells.push(`<figure><img src="data:image/png;base64,${data}"><figcaption>${s.label}</figcaption></figure>`);
  }
  const sheet = await browser.newPage({ viewport: { width: 1520, height: 800 } });
  await sheet.setContent(`<style>body{margin:10px;background:#222;color:#eee;font:14px sans-serif;display:flex;flex-wrap:wrap;gap:10px}
figure{margin:0}img{width:745px;display:block}figcaption{padding:4px 0;max-width:745px}</style>${cells.join('')}`);
  await sheet.screenshot({ path: resolve(out, 'sheet.jpg'), type: 'jpeg', quality: 84, fullPage: true });
  console.log(shots.map((s) => s.label).join('\n'));
} finally {
  await browser?.close();
  await server.close();
}
