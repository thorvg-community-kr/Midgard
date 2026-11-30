// Captures of a run of the defence in the real app: the start, the edge of the play area, the view above the World
// Tree, pollution and its purifying, Odin hurt, and the sheet that ends the run; at desktop 1440x900 and phone
// 390x844, in English and Korean.
// Run from the repository root: node studies/defence/capture.browser.mjs [desk|phone] [en|kr] [scene ...]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const out = resolve(process.env.DEFENCE_SHOTS ?? 'artifacts/refactor/codex-incremental/defence/captures');
await mkdir(out, { recursive: true });
const args = process.argv.slice(2),
  devices = ['desk', 'phone'].filter((d) => !args.some((a) => ['desk', 'phone'].includes(a)) || args.includes(d)),
  languages = ['en', 'kr'].filter((l) => !args.some((a) => ['en', 'kr'].includes(a)) || args.includes(l)),
  wanted = args.filter((a) => !['desk', 'phone', 'en', 'kr'].includes(a)),
  seed = Number(process.env.DEFENCE_SEED ?? 5);
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
const shots = [];
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of devices)
    for (const language of languages) {
      const touch = device === 'phone',
        viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 };
      const context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 });
      if (language === 'kr') await context.addInitScript(() => localStorage.setItem('midgard.locale', 'KR'));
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
      // Frames on the interface clock; the world advances by the game's own speed.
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
        for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
      };
      const shot = async (name, label) => {
        if (wanted.length && !wanted.includes(name)) return;
        const file = `${device}-${language}-${name}.png`;
        await page.screenshot({ path: resolve(out, file) });
        shots.push({ file, label, device, language });
      };
      await frames(4);
      await click('new-game', true);
      await frames(8);
      await page.keyboard.press('Escape');
      await frames(30);
      if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
      // What the scenes need of the engine, by name.
      await page.evaluate(async () => {
        const mods = {
          area: await import('/packages/engine/src/play-area.ts'),
          pollution: await import('/packages/engine/src/pollution.ts'),
          sprouts: await import('/packages/engine/src/sprouts.ts'),
          raids: await import('/packages/engine/src/raid-progression.ts'),
          monsters: await import('/packages/engine/src/town-monsters.ts'),
          events: await import('/packages/engine/src/combat-events.ts'),
          catalog: await import('/packages/engine/src/building-catalog.ts'),
          geometry: await import('/packages/engine/src/geometry.ts'),
          tree: await import('/packages/engine/src/world-tree-bough.ts'),
          perks: await import('/packages/engine/src/odin-perks.ts'),
          player: await import('/packages/engine/src/odin-player.ts'),
          encounters: await import('/packages/engine/src/town-encounters.ts'),
          state: await import('/apps/web/src/native/game-app-state.ts'),
        };
        window.defence = mods;
        const g = () => goldfantasy.app.gameSession.game;
        window.town = () => g().town;
        window.game = g;
        // Sets Odin down at a point of the play area and lets the view settle on him.
        window.odinTo = (at) => {
          const t = g().town, o = t.folk[0];
          o.position = t.grid.nearestWalkable(at);
          o.path = [];
          o.ordered = false;
        };
        // Sets the raiders that are on their way down at the gate of the way in they came out by, so a picture does
        // not wait half a minute for the walk in from out of sight.
        window.raidersToGates = (entries) => {
          const t = g().town, open = t.home.open ?? t.grid;
          for (const m of t.beasts) {
            if (!m.raider || m.health <= 0 || mods.area.inPlay(t.world, m.position)) continue;
            let best = entries[0], gap = Infinity;
            for (const e of entries) {
              const d = Math.hypot(e.mouth.x - m.position.x, e.mouth.y - m.position.y);
              if (d < gap) [best, gap] = [e, d];
            }
            m.position = open.nearestWalkable({ x: best.gate.x + Math.sin(m.id) * 1.4, y: best.gate.y + Math.cos(m.id * 1.7) * 1.4 });
            m.path = [];
          }
        };
        // The widest view, and the usual one four wheel notches in.
        window.zoomTo = (which) => {
          const game = g(), widest = mods.state.widestZoom(game),
            z = which === 'wide' ? widest : widest * Math.pow(mods.state.GameAppState.zoomStep, 4);
          game.camera.zoom = z;
          game.zoomGoal = z;
        };
        window.takeChoices = () => {
          const t = g().town;
          for (let i = 0; i < 40 && mods.perks.pendingPerks(t); ++i) if (!mods.perks.takeOffered(t, 0)) break;
        };
      });
      const info = await page.evaluate(() => {
        const t = town(), a = defence.area.playArea(t.world);
        return { camp: t.world.camp(), entries: a.entries, shore: a.shore, foot: defence.tree.worldTreeFoot(t.world), box: a.box };
      });
      const settle = async (n = 14) => {
        await page.evaluate(() => takeChoices());
        await frames(n);
        await page.evaluate(() => takeChoices());
        await frames(2);
      };
      // 1. The start: Odin alone on the living shore, the first card over his head.
      await frames(6);
      await shot('01-start', 'The start: Odin alone on the living shore');
      await dismiss();
      // Quiet for the pictures of the land: the stream is switched off while they are set up.
      await page.evaluate(() => defence.raids.setInvasionDials({ stream: false }));
      // 2. The edge of the play area: Odin at the gate of the first entry, the wild land beyond.
      await page.evaluate((info) => {
        const e = info.entries[1] ?? info.entries[0], c = info.camp;
        // A step inside the rim from the gate, toward the middle.
        const d = Math.hypot(c.x - e.gate.x, c.y - e.gate.y) || 1;
        odinTo({ x: e.gate.x + ((c.x - e.gate.x) / d) * 2.2, y: e.gate.y + ((c.y - e.gate.y) / d) * 2.2 });
      }, info);
      await settle(40);
      await dismiss();
      // The player pushes him on, out toward the land beyond: he stands at the rim and one line says why.
      await page.evaluate((info) => {
        const e = info.entries[1] ?? info.entries[0], c = info.camp, d = Math.hypot(e.gate.x - c.x, e.gate.y - c.y) || 1;
        defence.player.steerOdin(town(), { x: (e.gate.x - c.x) / d, y: (e.gate.y - c.y) / d }, true);
      }, info);
      await frames(28);
      await shot('02-edge', 'The edge of the play area at a way in: pushed on, Odin stands at the rim; the wild land lies beyond, dim');
      await page.evaluate(() => defence.player.steerOdin(town(), { x: 0, y: 0 }));
      // 3. The view above the World Tree: Odin on the shore where it rises.
      await page.evaluate((info) => odinTo(info.shore ?? info.camp), info);
      await settle(40);
      await dismiss();
      await shot('03-world-tree', 'The shore by the World Tree: what lies above it');
      // 4. Pollution: a group has walked in from an entry; the ground they crossed is browned.
      await page.evaluate((info) => {
        const t = town(), c = info.camp, e = info.entries[1] ?? info.entries[0], d = Math.hypot(c.x - e.gate.x, c.y - e.gate.y) || 1;
        // Odin and six tree children stand a few steps inside the way in.
        const at = { x: e.gate.x + ((c.x - e.gate.x) / d) * 6.5, y: e.gate.y + ((c.y - e.gate.y) / d) * 6.5 };
        odinTo(at);
        zoomTo('wide');
        for (let i = 0; i < 6; ++i) defence.sprouts.makeSprout(t, 0, t.grid.nearestWalkable({ x: at.x + 1 + (i % 3) * 0.7, y: at.y + 1 + Math.floor(i / 3) * 0.7 }));
        // A thick flow for the picture: five times the stream's, a few groups at once.
        defence.raids.setInvasionDials({ stream: true, size: 5 });
        for (let i = 0; i < 4; ++i) defence.encounters.sendGroupNow(t);
      }, info);
      for (let i = 0; i < 2; ++i) await settle(20);
      await page.evaluate((info) => raidersToGates(info.entries), info);
      for (let i = 0; i < 2; ++i) await settle(20);
      await page.evaluate((info) => raidersToGates(info.entries), info);
      for (let i = 0; i < 2; ++i) await settle(20);
      await dismiss();
      await shot('04-pollution', 'Polluted ground: browned where the creatures walked in');
      // 5. Purifying: the stream stops, Odin's people stand on the browned ground and it lives again.
      await page.evaluate(() => {
        const t = town();
        defence.raids.setInvasionDials({ stream: false });
        t.beasts.length = 0;
      });
      for (let i = 0; i < 5; ++i) await settle(20);
      await shot('05-purified', 'Purified again: the ground round Odin and his people lives');
      // 6. Odin hurt: his health bar and the horde round him.
      await page.evaluate(() => {
        const t = town(), o = t.folk[0];
        defence.raids.setInvasionDials({ stream: true, size: 2 });
        zoomTo('usual');
        o.health = 0.35;
      });
      for (let i = 0; i < 3; ++i) await settle(16);
      await page.evaluate((info) => raidersToGates(info.entries), info);
      for (let i = 0; i < 2; ++i) await settle(16);
      await page.evaluate(() => { town().folk[0].health = Math.min(town().folk[0].health, 0.3); });
      await frames(3);
      await shot('06-odin-hurt', 'Odin hurt: his health at a glance');
      // 7. The end: Odin falls and the sheet tells how long he held.
      await page.evaluate(() => { const t = town(); t.folk[0].health = 0; t.strikeDown(t.folk[0], 'Killed by monsters'); });
      await frames(4);
      // The sheet's moment runs on the interface's own clock, which is the wall clock here.
      await page.waitForTimeout(2400);
      await frames(4);
      await shot('07-end', 'The end of the run: how long he held, and the way to begin again');
      if (errors.length) console.log(`${device}-${language} page errors:`, errors.slice(0, 5));
      await context.close();
    }
  await writeFile(resolve(out, 'shots.json'), JSON.stringify(shots, null, 2));
  console.log(shots.map((s) => s.file).join('\n'));
} finally {
  await browser?.close();
  await server.close();
}
