// Captures a band fight at zoom 6 as an animated webp, a frame every thirtieth of a second on a fixed 60 Hz clock:
// twelve tree children of the fighting kinds follow Odin on the founding shore against a group of the stream, and
// the player walks Odin a step aside halfway through. Run from the repository root of any copy:
//   node studies/strike/capture.mjs <label> [outDir]
// Writes <outDir>/<label>-fight-z6.webp (outDir defaults to artifacts/refactor/opus-strike).
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const [label = 'now', outArg] = process.argv.slice(2);
const out = resolve(outArg ?? 'artifacts/refactor/opus-strike');
const frames = resolve(out, `frames-${label}`);
await rm(frames, { recursive: true, force: true });
await mkdir(frames, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
  const failed = await page.evaluate(() => (window.goldfantasy ? '' : document.querySelector('#startup-error')?.textContent));
  if (failed) throw Error(failed);
  await page.evaluate(() => {
    goldfantasy.host.stop();
    window.frameNo = Math.ceil((goldfantasy.app.lastFrame || 0) * 60) + 1;
    window.frame = () => goldfantasy.host.render(++window.frameNo / 60);
  });
  const step = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.frame(); }, n);
  await step(30);
  const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
  await step(30);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { window.frame(); return !!goldfantasy.app.gameSession?.game && goldfantasy.app.current === 'Game'; }, undefined, { polling: 10, timeout: 60000 });
  await step(300);
  for (let i = 0; i < 8; i++) {
    const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
    if (!ok) break;
    await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
    await step(4);
  }
  await page.mouse.move(950, 595);
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town, o = t.folk[0];
    const [{ Terrain }, sprouts, band, monsters, gates, ranks] = await Promise.all([
      import('/packages/engine/src/world-types.ts'),
      import('/packages/engine/src/sprouts.ts'),
      import('/packages/engine/src/odin-band.ts'),
      import('/packages/engine/src/town-monsters.ts'),
      import('/packages/engine/src/gate-progression.ts'),
      import('/packages/engine/src/combat-events.ts'),
    ]);
    for (let y = Math.floor(o.position.y) - 14; y < o.position.y + 14; ++y)
      for (let x = Math.floor(o.position.x) - 14; x < o.position.x + 14; ++x)
        if (t.world.inside(x, y)) Object.assign(t.world.at(x, y), { terrain: Terrain.Grass, trees: 0, revealed: true });
    ++t.changes;
    t.beasts.length = 0;
    // Nobody levels: the choice of cards would cover the fight.
    t.rewardExperience = () => {};
    // Tiles across (to the right on screen) and down from where Odin stands.
    const base = { ...o.position }, at = (dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
    const kinds = ['warrior', 'archer', 'breaker', 'warrior', 'mage', 'warrior'];
    for (let i = 0; i < 6; ++i) sprouts.makeSprout(t, sprouts.TreeSpecies.GreenFir, at(-0.6 + (i % 3) * 0.35, -0.3 + Math.floor(i / 3) * 0.45), kinds[i]);
    band.setShare(t, 1);
    window.stage = () => {
      const gate = gates.gateOrder(t)[0], M = ranks.MonsterRank;
      const sent = monsters.sendRanks(t, gate, [M.Grunt, M.Grunt, M.Swarmer]);
      sent.forEach((m, i) => {
        m.position = at(1.3 + (i % 2) * 0.4, -0.4 + i * 0.4);
        m.path = [];
        m.health = m.vigor = m.health * 3;
      });
    };
    g.camera.zoom = 6;
  });
  const dismiss = async () => {
    for (let k = 0; k < 4; k++) {
      const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
      if (!ok) return;
      await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
      await page.mouse.move(950, 595);
      await step(1);
    }
  };
  await step(150);
  await dismiss();
  await page.evaluate(() => window.stage());
  await step(10);
  await dismiss();
  const shots = 150;
  for (let i = 0; i < shots; i++) {
    // Halfway through the player walks Odin a step to the left for a third of a second.
    if (i === 70) await page.keyboard.down('a');
    if (i === 80) await page.keyboard.up('a');
    if (i % 10 === 0) await dismiss();
    await step(2);
    await page.screenshot({ path: resolve(frames, `f${String(i).padStart(3, '0')}.png`) });
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', resolve(frames, 'f%03d.png'), '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '80', '-loop', '0', resolve(out, `${label}-fight-z6.webp`)]);
  // Half speed, so a swing's wind-up, contact and follow-through can be followed by eye.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '15', '-i', resolve(frames, 'f%03d.png'), '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '80', '-loop', '0', resolve(out, `${label}-fight-z6-half.webp`)]);
  if (errors.length) console.log(errors);
  console.log('wrote', resolve(out, `${label}-fight-z6.webp`));
} finally {
  await browser?.close();
  await server.close();
}
