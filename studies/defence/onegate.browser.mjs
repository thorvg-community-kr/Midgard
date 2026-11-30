// The one way in, in the real app: the scripted player of `studies/play` plays seed 5 (or DEFENCE_SEED) inside the
// page, and at minutes 1, 5 and 10 two pictures are taken at the widest zoom: the view as the player has it round Odin,
// and the view from halfway between the start and the gate, where the field meets the way in (the world paused for
// it, Odin put back after). Desktop 1440x900 and a phone 390x844. Prints the raiders in view, in the play area and
// on the field for each picture.
// Run from the repository root: node studies/defence/onegate.browser.mjs [desk|phone]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.env.DEFENCE_SHOTS ?? 'artifacts/refactor/opus-onegate/captures');
await mkdir(out, { recursive: true });
const args = process.argv.slice(2),
  devices = ['desk', 'phone'].filter((d) => !args.length || args.includes(d)),
  seed = Number(process.env.DEFENCE_SEED ?? 5),
  marks = [1, 5, 10];
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const notes = [];
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of devices) {
    const touch = device === 'phone',
      viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
    const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
    await page.evaluate(() => {
      if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
      goldfantasy.host.stop();
      window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
    });
    const frames = (n, step = 0.16) =>
      page.evaluate(({ n, step }) => {
        const { host, app } = goldfantasy;
        for (let i = 0; i < n; i++) {
          const seconds = (window.shotClock += step);
          if (i >= n - 2) host.render(seconds);
          else app.render(host.width, host.height, seconds);
        }
      }, { n, step });
    const bounds = (id, menu = false) =>
      page.evaluate(({ id, menu }) => {
        const app = goldfantasy.app;
        return (menu ? app.overlay : app.gameSession.game.context).controls.find((c) => c.enabled && c.id === id)?.bounds;
      }, { id, menu });
    const click = async (id, menu = false) => {
      const r = await bounds(id, menu);
      if (!r) return false;
      if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
      else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
      await frames(2);
      return true;
    };
    const dismiss = async () => {
      for (let i = 0; i < 10 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
    };
    await frames(4);
    await click('new-game', true);
    await frames(8);
    await page.keyboard.press('Escape');
    await frames(30);
    if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
    await dismiss();
    await page.evaluate(async () => {
      window.game = () => goldfantasy.app.gameSession.game;
      window.mods = {
        area: await import('/packages/engine/src/play-area.ts'),
        geometry: await import('/packages/engine/src/geometry.ts'),
        state: await import('/apps/web/src/native/game-app-state.ts'),
        names: await import('/packages/engine/src/thought-names.ts'),
      };
      const { startPlay } = await import('/studies/play/player.ts');
      const g = game();
      window.player = startPlay(g.town, g);
      window.begun = g.town.time;
      window.widest = () => {
        const g = game(), zoom = mods.state.widestZoom(g);
        g.camera.zoom = zoom;
        g.zoomGoal = zoom;
      };
      // Raiders on screen, in the play area and on its field, and the kinds afield.
      window.count = () => {
        const g = game(), t = g.town, host = goldfantasy.host, cam = g.camera, area = mods.area.playArea(t.world);
        let view = 0, inside = 0, field = 0;
        const kinds = {};
        for (const m of t.beasts) {
          if (!m.raider || m.health <= 0) continue;
          const p = mods.geometry.project(m.position.x, m.position.y),
            x = (p.x - cam.x) * cam.zoom + host.width / 2,
            y = (p.y - cam.y) * cam.zoom + host.height / 2;
          if (x > -12 && x < host.width + 12 && y > -4 && y < host.height + 32) ++view;
          if (mods.area.inPlay(t.world, m.position)) ++inside;
          if (mods.area.onField(t.world, Math.floor(m.position.x), Math.floor(m.position.y))) ++field;
          const k = mods.names.thoughtName(t.world.dungeons(), m);
          kinds[k] = (kinds[k] ?? 0) + 1;
        }
        return { minute: +((t.time - begun) / 60).toFixed(2), view, inside, field, kinds, odin: t.folk[0].position };
      };
    });
    for (const minute of marks) {
      await page.evaluate((minute) => {
        const g = game(), t = g.town;
        while (t.time - begun < minute * 60) {
          t.advance(0.1);
          g.dispatchWork();
          if (!player.step(0.1)) break;
        }
      }, minute);
      await page.evaluate(() => widest());
      await frames(8);
      await dismiss();
      await frames(2);
      const asPlayed = `${device}-seed${seed}-min${String(minute).padStart(2, '0')}-a-odin.png`;
      await page.screenshot({ path: resolve(out, asPlayed) });
      notes.push({ file: asPlayed, device, minute, view: 'round Odin', ...(await page.evaluate(() => count())) });
      // Halfway between the start and the gate of the one way in, the world paused.
      const odin = await page.evaluate(() => {
        const g = game(), t = g.town, o = t.folk[0], area = mods.area.playArea(t.world), gate = area.entries[area.way].gate, c = t.world.camp();
        const was = { ...o.position };
        g.paused = true;
        o.position = t.grid.nearestWalkable({ x: (c.x + gate.x) / 2, y: (c.y + gate.y) / 2 });
        widest();
        return was;
      });
      await frames(24);
      const toWay = `${device}-seed${seed}-min${String(minute).padStart(2, '0')}-b-way.png`;
      await page.screenshot({ path: resolve(out, toWay) });
      notes.push({ file: toWay, device, minute, view: 'toward the way in', ...(await page.evaluate(() => count())) });
      await page.evaluate((was) => {
        const g = game(), o = g.town.folk[0];
        o.position = was;
        o.path = [];
        g.paused = false;
      }, odin);
      await frames(12);
    }
    if (errors.length) notes.push({ device, errors: errors.slice(0, 5) });
    await context.close();
  }
} finally {
  await writeFile(resolve(out, `notes-seed${seed}.json`), JSON.stringify(notes, null, 1));
  for (const n of notes) console.log(JSON.stringify(n));
  await browser?.close();
  await server.close();
}
