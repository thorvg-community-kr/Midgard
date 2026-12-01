// Strips of tree children standing at ease round Odin (twelve of every kind, posted), over about four seconds, at the
// crowd's zoom, the usual zoom and close: breathing, the weight shifting, glances and each kind's gesture.
//   node studies/sprout-idle/capture.browser.mjs [--reduced] [--sparse]
// --sparse: two rows of one of every kind, close, over twelve seconds, so each gesture can be read.
import { mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const reduced = process.argv.includes('--reduced'),
  sparse = process.argv.includes('--sparse'),
  out = resolve('artifacts/refactor/exp-rounds2/idle', reduced ? 'reduced' : '', sparse ? 'sparse' : ''),
  W = 1200,
  H = 760;
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-sprout-idle'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' }),
    page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => {
    if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
    goldfantasy.host.stop();
    window.clock = 100;
  });
  const frames = (n, step = 1 / 30) => page.evaluate(([n, step]) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += step)); }, [n, step]);
  await frames(4, 0.16);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8, 0.16);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
  await page.evaluate(async () => (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false));
  await page.evaluate(async (sparse) => {
    const [sprouts, raids, band] = await Promise.all([
      import('/packages/engine/src/sprouts.ts'),
      import('/packages/engine/src/raid-progression.ts'),
      import('/packages/engine/src/odin-band.ts'),
    ]);
    raids.setInvasionDials({ stream: false });
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0], camp = t.world.camp();
    t.told.push('perk:type:warrior', 'perk:type:archer', 'perk:type:mage', 'perk:type:breaker');
    o.position = t.grid.nearestWalkable({ x: camp.x, y: camp.y });
    o.path = [];
    const kinds = ['worker', 'warrior', 'archer', 'mage', 'breaker'];
    // A block to Odin's right on screen: (a, -a) runs across the screen, (b, b) down it.
    for (let i = 0; i < (sparse ? 10 : 60); ++i) {
      const a = sparse ? 0.4 + (i % 5) * 0.22 + (i >= 5 ? 0.11 : 0) : 0.5 + (i % 10) * 0.2, b = sparse ? (i >= 5 ? 0.25 : -0.45) : (Math.floor(i / 10) - 3) * 0.26,
        at = { x: o.position.x + a + b, y: o.position.y - a + b },
        p = sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, at, kinds[sparse ? i % 5 : (i + Math.floor(i / 10)) % 5]);
      p.position = at;
      p.path = [];
    }
    band.setShare(t, 0);
    ++t.changes;
    // The world stands; the figures still play on the frame clock.
    g.paused = true;
  }, sparse);
  await page.mouse.move(W - 4, H - 4);
  await frames(60);
  for (const zoom of sparse ? [6] : [2.6, 4, 9]) {
    await page.evaluate((zoom) => { const g = goldfantasy.app.gameSession.game; g.camera.zoom = g.zoomGoal = zoom; }, zoom);
    await frames(30);
    const dir = resolve(out, `zoom-${String(zoom).replace('.', '')}`);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const cw = sparse ? 1080 : zoom >= 8 ? 560 : zoom >= 4 ? 520 : 360, ch = sparse ? 260 : zoom >= 8 ? 340 : zoom >= 4 ? 300 : 220;
    for (let k = 0; k < (sparse ? 24 : 16); k++) {
      await frames(sparse ? 15 : 8);
      if (k === 0) await page.screenshot({ path: `${dir}-full.png` });
      await page.screenshot({ path: `${dir}/${String(k).padStart(3, '0')}.png`, clip: sparse ? { x: W / 2 + 90, y: H / 2 + 100, width: 440, height: 250 } : { x: W / 2 + 6 * zoom, y: H / 2 - ch * 0.12, width: cw, height: ch } });
    }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${dir}/%03d.png`, '-vf', sparse ? 'tile=4x6' : 'tile=4x4', '-frames:v', '1', `${dir}-strip.png`]);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '4', '-i', `${dir}/%03d.png`, `${dir}.gif`]);
    console.log('zoom', zoom, 'done');
  }
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
