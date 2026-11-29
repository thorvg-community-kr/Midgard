// The camp and its fire in the real app (seed 5): the study player plays until the camp stands, then the frame is
// held at the camp by day and by night, at the usual zoom and close up, with tree children set round the fire.
// `node studies/camp/capture.browser.mjs <label>`; writes artifacts/refactor/opus-camp/<label>/.
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const label = process.argv[2] ?? 'now',
  // The drawing before the change put the fire at the camp's corner plus (0.62, 0.86).
  old = label.startsWith('before');
const out = resolve('artifacts/refactor/opus-camp', label);
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 });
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
  await page.mouse.move(1190, 10);
  for (let i = 0; i < 8 && (await click('guide-card/ok')); i++);
  const built = await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game;
    const { startPlay } = await import('/studies/play/player.ts');
    const { Structure } = await import('/packages/engine/src/building-catalog.ts');
    const player = startPlay(g.town, g),
      t = g.town;
    const camp = () => t.placed.find((b) => b.kind === Structure.Camp && b.built());
    for (let i = 0; i < 60 * 60 * 10 && !(camp() && t.time > 60 * 6.5); i++) {
      t.advance(0.1);
      g.dispatchWork();
      if (!player.step(0.1)) break;
    }
    return !!camp();
  });
  if (!built) throw Error('No camp');
  for (let i = 0; i < 8 && (await click('guide-card/ok')); i++);
  // Odin stands to the camp's left; tree children stand in front of the fire, behind it and beside the tent.
  const pose = (hour, zoom, ring) =>
    page.evaluate(async ({ hour, zoom, ring, old }) => {
      const g = goldfantasy.app.gameSession.game,
        t = g.town;
      const { Structure } = await import('/packages/engine/src/building-catalog.ts');
      const { isSprout } = await import('/packages/engine/src/sprouts.ts');
      const camp = t.placed.find((b) => b.kind === Structure.Camp);
      const c = camp.corner();
      t.editHour(hour);
      t.changes++;
      const odin = t.folk[0];
      // The view follows Odin to a point a tile above him: here it settles just right of the camp.
      odin.position = { x: camp.center.x + 1.6, y: camp.center.y + 0.4 };
      const { project } = await import('/packages/engine/src/geometry.ts');
      const aim = project(odin.position.x, odin.position.y);
      odin.path = [];
      const { forgetTicks } = await import('/apps/web/src/native/presented-motion.ts');
      forgetTicks(t);
      g.camera.x = aim.x;
      g.camera.y = aim.y - 32;
      const kids = t.folk.filter((p) => isSprout(p) && p.health > 0);
      // Round the fire's foot: before it on screen (nearer the viewer), behind it, and to its side.
      const { campfireSpot } = await import('/packages/engine/src/camp-fire.ts');
      const fire = old ? { x: c.x + 0.62, y: c.y + 0.86 } : campfireSpot(camp);
      const spots = ring
        ? [
            [0.22, 0.22], // just before the fire
            [0.06, 0.4], // before it, a little left
            [0.4, 0.06], // before it, a little right
            [-0.32, -0.32], // behind it
            [-0.16, -0.16], // just behind it
            [-0.38, 0.3], // at its left
            [0.65, 0.65], // well before it
          ]
        : [];
      kids.forEach((p, i) => {
        if (i >= spots.length) return;
        p.position = { x: fire.x + spots[i][0], y: fire.y + spots[i][1] };
        p.path = [];
      });
      g.camera.zoom = zoom;
      return { camp: { ...camp.center }, kids: kids.length };
    }, { hour, zoom, ring, old });
  const shot = async (name, text) => {
    const file = name + '.png';
    await page.screenshot({ path: resolve(out, file) });
    shots.push({ file, label: text });
  };
  for (const [hour, when] of [[11, 'day'], [22.5, 'night']])
    for (const [zoom, how] of [[1, 'usual'], [3.2, 'near'], [7, 'close']])
      for (const ring of [false, true]) {
        for (let i = 0; i < 8 && (await click('guide-card/ok')); i++);
        await page.mouse.move(1190, 10);
        const info = await pose(hour, zoom, ring);
        await frames(ring ? 1 : 6);
        await shot(`${when}-${how}-${ring ? 'ring' : 'work'}`, `${when}, ${how} zoom (${zoom}), ${ring ? 'tree children set round the fire' : 'as they work'}; ${info.kids} tree children`);
      }
  // Pointing at the fire: what the hover names.
  await pose(11, 7, false);
  await frames(4);
  const fireAt = await page.evaluate(async (old) => {
    const g = goldfantasy.app.gameSession.game,
      t = g.town;
    const { Structure } = await import('/packages/engine/src/building-catalog.ts');
    const { project } = await import('/packages/engine/src/geometry.ts');
    const { campfireSpot } = await import('/packages/engine/src/camp-fire.ts');
    const camp = t.placed.find((b) => b.kind === Structure.Camp);
    const c = camp.corner(),
      at = old ? { x: c.x + 0.62, y: c.y + 0.86 } : campfireSpot(camp),
      p = project(at.x, at.y);
    p.y -= 6;
    return g.camera.toScreen(p, g.viewWidth, g.viewHeight);
  }, old);
  await page.mouse.move(fireAt.x, fireAt.y);
  await frames(3);
  await shot('day-close-hover-fire', 'The pointer on the fire');
  if (errors.length) console.log('errors', errors);
  const cells = [];
  for (const s of shots) {
    const data = (await readFile(resolve(out, s.file))).toString('base64');
    cells.push(`<figure><img src="data:image/png;base64,${data}"><figcaption>${label}/${s.file}: ${s.label}</figcaption></figure>`);
  }
  const sheet = await browser.newPage({ viewport: { width: 1640, height: 800 } });
  await sheet.setContent(`<style>body{margin:10px;background:#222;color:#eee;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:10px}
figure{margin:0}img{width:800px;display:block}figcaption{padding:4px 0;max-width:800px}</style>${cells.join('')}`);
  await sheet.screenshot({ path: resolve(out, 'sheet.jpg'), type: 'jpeg', quality: 84, fullPage: true });
} finally {
  await browser?.close();
  await server.close();
}
