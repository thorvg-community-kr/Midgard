// Captures Odin and a band walking a square by keys (up, right, down, left) at zoom 2.46, frame by frame, and writes
// the frames and the on-screen speed of each leg. Run from the repository root:
//   node studies/movement/screen-square.browser.mjs OUT_DIR
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.argv[2] ?? 'artifacts/refactor/opus-screenspeed/square');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  await page.evaluate(() => {
    goldfantasy.host.stop();
    window.clock = Math.max(0, goldfantasy.app.lastFrame || 0);
  });
  const frames = (n, step = 1 / 30) => page.evaluate(({ n, step }) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += step)); }, { n, step });
  await frames(4, 0.16);
  await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds).then((r) => page.mouse.click(r.x + r.w / 2, r.y + r.h / 2));
  await frames(8, 0.16);
  await page.keyboard.press('Escape');
  await frames(28, 0.16);
  // A flat field round him and a band of twelve, so the ground does not change the pace and the band can be seen.
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
    const { Terrain } = await import('/packages/engine/src/world-types.ts');
    const { Calling, Race, Role } = await import('/packages/engine/src/person.ts');
    const { setShare } = await import('/packages/engine/src/odin-band.ts');
    for (let y = Math.floor(o.position.y) - 14; y < o.position.y + 14; ++y)
      for (let x = Math.floor(o.position.x) - 14; x < o.position.x + 14; ++x)
        if (t.world.inside(x, y)) Object.assign(t.world.at(x, y), { terrain: Terrain.Grass, trees: 0, revealed: true });
    t.beasts.length = 0;
    ++t.changes;
    for (let i = 0; i < 12; ++i) {
      const p = t.makePerson(Role.Resident, Calling.Settler, t.grid.nearestWalkable({ x: o.position.x + Math.cos(i * 2.4) * 1.5, y: o.position.y + Math.sin(i * 2.4) * 1.5 }), Race.TreeBorn);
      p.autoMode = true;
      t.folk.push(p);
    }
    setShare(t, 1);
    for (const c of g.context.controls) if (c.enabled && c.id === 'guide-card/ok') c.press?.();
    g.camera.zoom = 2.46;
  });
  for (let i = 0; i < 6; i++) {
    const r = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
    if (!r) break;
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await frames(2);
  }
  await page.mouse.move(950, 590);
  await frames(60);
  const odinScreen = () => page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, o = g.town.folk[0];
    const { project } = await import('/packages/engine/src/geometry.ts');
    const s = project(o.position.x, o.position.y);
    return { x: s.x * g.camera.zoom, y: s.y * g.camera.zoom, time: g.town.time, zoom: g.camera.zoom };
  });
  const legs = [];
  let frame = 0;
  for (const key of ['w', 'd', 's', 'a']) {
    await page.keyboard.down(key);
    await frames(6);
    const a = await odinScreen();
    for (let i = 0; i < 24; i++) {
      await frames(1);
      if (i % 2 === 0) await page.screenshot({ path: resolve(out, `f${String(frame++).padStart(3, '0')}.png`) });
    }
    const b = await odinScreen();
    await page.keyboard.up(key);
    legs.push({ key, pxPerSecond: +(Math.hypot(b.x - a.x, b.y - a.y) / (b.time - a.time)).toFixed(1), zoom: b.zoom });
    await frames(4);
  }
  await writeFile(resolve(out, 'legs.json'), JSON.stringify({ legs, errors }, null, 1));
  console.log(JSON.stringify(legs), errors.length ? errors : '');
} finally {
  await browser?.close();
  await server.close();
}
