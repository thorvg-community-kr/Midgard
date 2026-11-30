// The reward felt for a kill and for a level, in the real app: a busy fight with kills landing (the mana motes pulled
// into Odin), the run's tally rising under the clock, the level moment as a strip of frames, and a level gained with
// a tool in hand (it is in hand again once the choice is made). Also times the level moment on the interface clock:
// from the level to the first card that can be taken, and from the choice until play goes on.
//   node studies/defence/reward.browser.mjs [desk|phone] [fight|tally|level|tool|times] [--out dir] [--root dir]
// Pictures go to artifacts/refactor/codex-incremental/defence/reward/ (or --out), named <device>-<scene>-<n>.png,
// and a strip of each run of frames as <device>-<scene>-strip.png (made with Python's PIL).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/codex-incremental/defence/reward'),
  devices = ['desk', 'phone'].filter((d) => !args.some((a) => ['desk', 'phone'].includes(a)) || args.includes(d)),
  every = ['fight', 'tally', 'level', 'tool', 'times'],
  scenes = every.filter((s) => !args.some((a) => every.includes(a)) || args.includes(s)),
  seed = Number(process.env.DEFENCE_SEED ?? 5);
await mkdir(out, { recursive: true });

/** Puts frames side by side in one picture, each cropped to `crop` ([x, y, w, h]) when given. */
function strip(files, to, crop) {
  const py = `
import sys, json
from PIL import Image
files, to, crop = json.loads(sys.argv[1]), sys.argv[2], json.loads(sys.argv[3])
ims = [Image.open(f) for f in files]
if crop: ims = [im.crop((crop[0], crop[1], crop[0] + crop[2], crop[1] + crop[3])) for im in ims]
w, h = sum(im.width for im in ims) + 6 * (len(ims) - 1), max(im.height for im in ims)
sheet = Image.new('RGB', (w, h), (20, 18, 30))
x = 0
for im in ims:
    sheet.paste(im, (x, 0)); x += im.width + 6
sheet.save(to)
`;
  execFileSync('python3', ['-I', '-c', py, JSON.stringify(files), to, JSON.stringify(crop ?? null)]);
}

// `--root <dir>` serves another checkout (before a change), as `crowd-frame.browser.mjs` does: nothing is written in it.
const rootAt = args.indexOf('--root'),
  root = rootAt >= 0 ? resolve(args[rootAt + 1]) : null,
  cache = root ? mkdtempSync(join(tmpdir(), 'reward-')) : null;
const server = await createServer(
  root
    ? { root, configFile: false, optimizeDeps: { exclude: ['@thorvg/webcanvas'] }, cacheDir: cache, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } } }
    : { logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } },
);
let browser;
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const device of devices)
    for (const scene of scenes) {
      const touch = device === 'phone',
        viewport = touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 1 }),
        page = await context.newPage();
      page.on('pageerror', (e) => console.log('page error', e.message));
      page.on('console', (m) => m.text().startsWith('LOOK') && console.log(device, scene, m.text().slice(5)));
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=${seed}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
      await page.evaluate(() => {
        if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
        goldfantasy.host.stop();
        window.shotClock = Math.max(0, goldfantasy.app.lastFrame || 0);
      });
      // Frames on the interface clock, `step` seconds apart; the world goes on by the game's own speed.
      const frames = (n, step = 1 / 60) =>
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
      const press = async (r) => {
        if (touch) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2);
        else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
      };
      const click = async (id, menu = false) => {
        const r = await bounds(id, menu);
        if (!r) return false;
        await press(r);
        await frames(2, 0.16);
        return true;
      };
      await frames(4, 0.16);
      await click('new-game', true);
      await frames(8, 0.16);
      await page.keyboard.press('Escape');
      await frames(30, 0.16);
      for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
      if (!touch) await page.mouse.move(viewport.width - 60, viewport.height - 40);
      await page.evaluate(async () => {
        const game = goldfantasy.app.gameSession.game;
        // The interface runs on the frames' own clock, not the wall's: a picture taken between frames costs it nothing.
        goldfantasy.app.gameSession.services.frameTime = () => window.shotClock;
        window.mods = {
          level: await import('/packages/engine/src/level-up.ts'),
          perks: await import('/packages/engine/src/odin-perks.ts'),
          person: await import('/packages/engine/src/person.ts'),
          tools: await import('/packages/engine/src/game-tools.ts'),
          sprouts: await import('/packages/engine/src/sprouts.ts'),
          band: await import('/packages/engine/src/odin-band.ts'),
          monsters: await import('/packages/engine/src/town-monsters.ts'),
          raids: await import('/packages/engine/src/raid-progression.ts'),
          ranks: await import('/packages/engine/src/combat-events.ts'),
          entries: await import('/packages/engine/src/gate-progression.ts'),
          particles: await import('/packages/native-renderer/src/particles/particle-system.ts'),
          dials: await import('/packages/engine/src/odin-dials.ts'),
        };
        window.game = game;
        // Odin gains one level, as the horde's kills give it.
        window.levelUp = () => {
          const odin = game.town.folk[0];
          mods.level.gainExperience(game.town, odin, mods.person.odinLevelNeed(odin.level) - odin.experience);
        };
        // The first two choices made out of sight (the first is one fixed card), so the next level deals three.
        window.ready = () => {
          for (let i = 0; i < 16; ++i) {
            window.levelUp();
            const three = mods.perks.perkOffer(game.town)?.fixed === false;
            mods.perks.takeOffered(game.town, 0);
            if (three) break;
          }
        };
        // A building's tool in hand: the first of these that is open.
        window.holdTool = () => {
          for (const k of ['Tent', 'Campfire', 'Road']) if ((game.selectTool(mods.tools.Tool[k]), game.tool)) return k;
        };
        // The first card whose choice opens nothing (no building set), so a tool kept can be seen.
        window.plainCard = () => Math.max(0, mods.perks.perkOffer(game.town)?.cards.findIndex((c) => c.kind !== 'set') ?? 0);
      });
      const shots = [];
      const shot = async (name, clip) => {
        const file = resolve(out, `${device}-${scene}-${name}.png`);
        await page.screenshot({ path: file, clip });
        shots.push(file);
        return file;
      };
      /** A fight round Odin: tree children and raiders that can fall, the stream off, groups sent in close by. */
      const stageFight = (kids, raiders) =>
        page.evaluate(({ kids, raiders }) => {
          const town = game.town,
            odin = town.folk[0],
            R = mods.ranks.MonsterRank,
            mix = [R.Swarmer, R.Grunt, R.Swarmer, R.Brute, R.Swarmer, R.Grunt, R.Spitter, R.Swarmer],
            kinds = ['warrior', 'warrior', 'archer', 'worker', 'breaker', 'mage'],
            at = (dx, dy) => town.grid.nearestWalkable({ x: odin.position.x + dx, y: odin.position.y + dy });
          mods.raids.setInvasionDials({ stream: false });
          // No level comes in this picture: its cards would stop the fight.
          mods.dials.setOdinDials({ levels: 0.0001 });
          town.told.push('perk:type:warrior', 'perk:type:archer', 'perk:type:mage', 'perk:type:breaker');
          for (let i = 0; i < kids; ++i) {
            const spread = 1.5 + 0.4 * Math.sqrt(i);
            mods.sprouts.makeSprout(town, mods.sprouts.TreeSpecies.GreenFir, at(Math.cos(i * 2.4) * spread, Math.sin(i * 2.4) * spread), kinds[i % kinds.length]);
          }
          mods.band.setShare(town, 1);
          let group = 0;
          window.sendNear = () => {
            const afield = town.beasts.filter((m) => m.health > 0).length;
            if (afield >= raiders) return;
            const sent = mods.monsters.sendRanks(town, mods.entries.gateOrder(town)[0] ?? 0, Array.from({ length: 6 }, (_, k) => mix[(group + k) % mix.length]));
            ++group;
            // Set down round the crowd about Odin, weak, so they are met and felled in view.
            sent.forEach((m, k) => {
              const a = (group * 6 + k) * 2.4, r = 2.5 + (k % 3);
              m.position = at(Math.cos(a) * r, Math.sin(a) * r);
              m.path = [];
              m.health = 0.3;
            });
          };
          window.keep = () => {
            for (const p of town.folk) if (p.health < 0.4) p.health = 1;
          };
        }, { kids, raiders });
      const advance = async (seconds) => {
        for (let i = 0; i < seconds * 60; i += 15) {
          await page.evaluate(() => { window.sendNear(); window.keep(); });
          await frames(15);
        }
      };

      if (scene === 'fight') {
        await stageFight(touch ? 40 : 70, touch ? 50 : 90);
        await advance(12);
        // Odin, and so the view, among the fight: the middle of the raiders still afoot.
        await page.evaluate(() => {
          const town = game.town, odin = town.folk[0],
            kids = town.folk.slice(1).filter((p) => p.health > 0),
            mid = { x: kids.reduce((s, p) => s + p.position.x, 0) / kids.length, y: kids.reduce((s, p) => s + p.position.y, 0) / kids.length },
            live = town.beasts.filter((m) => m.health > 0 && Math.hypot(m.position.x - mid.x, m.position.y - mid.y) < 10);
          if (!live.length) return;
          odin.position = town.grid.nearestWalkable({ x: live.reduce((s, m) => s + m.position.x, 0) / live.length, y: live.reduce((s, m) => s + m.position.y, 0) / live.length });
          odin.path = [];
        });
        await advance(2);
        for (let i = 0; i < 8 && (await bounds('guide-card/ok')); i++) await click('guide-card/ok');
        // Six frames a tenth of a second apart, and Odin close at hand in each.
        for (let i = 0; i < 6; ++i) {
          await page.evaluate(() => { window.sendNear(); window.keep(); });
          await frames(6);
          await shot(String(i));
        }
        const odin = await page.evaluate(() => {
          const g = game, o = g.town.folk[0];
          return g.toScreen(o.position);
        });
        const w = touch ? 300 : 520, h = touch ? 300 : 380;
        strip(shots, resolve(out, `${device}-fight-strip.png`), [Math.round(Math.max(0, Math.min(viewport.width - w, odin.x - w / 2))), Math.round(Math.max(0, Math.min(viewport.height - h, odin.y - h * 0.65))), w, h]);
        console.log(device, 'fight', JSON.stringify(await page.evaluate(() => ({ felled: game.town.chronicle.monstersSlain, alive: mods.particles.liveParticles(game.renderer)?.live }))));
      }
      if (scene === 'tally') {
        const clip = { x: Math.round(viewport.width / 2 - 130), y: 0, width: 260, height: touch ? 120 : 84 };
        // One felled, then the count reaching a hundred.
        for (const [from, to] of [[30, 31], [99, 100]]) {
          await page.evaluate((n) => (game.town.chronicle.monstersSlain = n), from);
          await frames(30);
          await page.evaluate((n) => (game.town.chronicle.monstersSlain = n), to);
          let was = 0;
          for (const t of [1, 4, 8, 12, 20, 36]) {
            await frames(t - was);
            was = t;
            await shot(`${to}-${t}`, clip);
          }
        }
        strip(shots, resolve(out, `${device}-tally-strip.png`));
      }
      if (scene === 'level' || scene === 'times') {
        // Frames a sixtieth apart from the frame of the level: when the first card can be taken, when all three can,
        // and from the choice until the game goes on.
        await page.evaluate(() => window.ready());
        await frames(30, 0.16);
        await page.evaluate(() => window.levelUp());
        const marks = [0.05, 0.15, 0.3, 0.45, 0.6, 0.9];
        let t = 0, first = -1, all = -1;
        for (let f = 1; f <= 120; ++f) {
          await frames(1);
          t = f / 60;
          const r = await page.evaluate(() => ['perk-cards/card-0/take', 'perk-cards/card-2/take', 'perk-cards/card-0'].map((id) => !!game.context.controls.find((c) => c.enabled && c.id === id)));
          if (first < 0 && r[2]) first = t;
          if (all < 0 && r[1]) all = t;
          if (scene === 'level' && marks.some((m) => Math.abs(m - t) < 1 / 120)) await shot(`in-${t.toFixed(2)}`);
        }
        const card = await page.evaluate(() => window.plainCard());
        const take = await bounds(`perk-cards/card-${card}/take`);
        await press(take);
        let back = -1;
        const outMarks = [0.1, 0.2, 0.35];
        for (let f = 1; f <= 90 && back < 0; ++f) {
          await frames(1);
          if (scene === 'level' && outMarks.some((m) => Math.abs(m - f / 60) < 1 / 120)) await shot(`out-${(f / 60).toFixed(2)}`);
          if (await page.evaluate(() => !game.paused && !game.context.inModal())) back = f / 60;
        }
        if (scene === 'level') {
          await frames(2);
          await shot('play');
          strip(shots, resolve(out, `${device}-level-strip.png`), touch ? null : [220, 60, 1000, 780]);
        }
        console.log(device, 'level moment', JSON.stringify({ firstCardTakeable: first, allCardsTakeable: all, choiceToPlay: back }));
      }
      if (scene === 'tool') {
        // A tent in hand (Homes open), a level gained, the plain card chosen: the tent is in hand again after.
        await page.evaluate(() => {
          window.ready();
          console.log('LOOK tool ' + window.holdTool());
        });
        const state = () => page.evaluate(() => JSON.stringify({ tool: game.tool, paused: game.paused, cards: game.context.inModal(), build: game.globalCard }));
        await frames(20);
        await shot('0-tool');
        console.log(device, 'tool before', await state());
        // On the desk a movement key is held down through the level: it steers Odin again when play goes on.
        if (!touch) await page.keyboard.down('d');
        await frames(10);
        await page.evaluate(() => window.levelUp());
        for (let i = 0; i < 300 && !(await bounds('perk-cards/card-0/take')); ++i) await frames(1);
        await frames(10);
        await shot('1-cards');
        console.log(device, 'tool at the cards', await state());
        const take = await bounds(`perk-cards/card-${await page.evaluate(() => window.plainCard())}/take`);
        await press(take);
        await frames(8);
        await shot('2-chosen');
        for (let i = 0; i < 180 && (await page.evaluate(() => game.paused)); ++i) await frames(1);
        const from = await page.evaluate(() => ({ ...game.town.folk[0].position }));
        await frames(40);
        await shot('3-play');
        const to = await page.evaluate(() => ({ ...game.town.folk[0].position }));
        if (!touch) await page.keyboard.up('d');
        console.log(device, 'tool after', await state(), 'Odin walked after the cards', Math.hypot(to.x - from.x, to.y - from.y).toFixed(2), 'tiles');
        strip(shots, resolve(out, `${device}-tool-strip.png`));
      }
      if (scene !== 'level' && scene !== 'fight' && scene !== 'tally' && scene !== 'tool') for (const f of shots) await rm(f, { force: true });
      await context.close();
    }
} finally {
  await browser?.close();
  await server.close();
  if (cache) rmSync(cache, { recursive: true, force: true });
}
