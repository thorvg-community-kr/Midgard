// Merged gear, kind clothes and kind skills (`kindUpgrades`) in the real app, headless:
//   figures: each kind at tiers 1 to 3 in two tree dyes, at the close, usual and crowd zoom, with the switch off and on;
//   skills:  each skill as a strip across its life at the close and usual zoom;
//   crowd:   160 tree children (a third merged) against 240 raiders, a few moments of the fight.
//   node studies/kind-gear/gallery.browser.mjs [figures|skills|crowd ...] [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const args = process.argv.slice(2),
  outAt = args.indexOf('--out'),
  out = resolve(outAt >= 0 ? args[outAt + 1] : 'artifacts/refactor/opus-kindgear/gallery'),
  modes = args.filter((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1)),
  want = (m) => !modes.length || modes.includes(m),
  viewport = { width: 1440, height: 900 };
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const index = { figures: [], skills: [], crowd: [] };

async function open(context) {
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 30)); }, n);
  await frames(4);
  const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
  await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
  await frames(8);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
  await frames(20);
  // A quiet stage: no stream, no guide, nobody but Odin; helpers for the scenes below.
  await page.evaluate(async () => {
    const g = goldfantasy.app.gameSession.game, t = g.town;
    window.m = {
      sprouts: await import('/packages/engine/src/sprouts.ts'),
      perks: await import('/packages/engine/src/odin-perks.ts'),
      monsters: await import('/packages/engine/src/town-monsters.ts'),
      combat: await import('/packages/engine/src/combat-events.ts'),
      person: await import('/packages/engine/src/person.ts'),
      equipment: await import('/packages/engine/src/equipment.ts'),
      skills: await import('/packages/engine/src/kind-skills.ts'),
      rows: await import('/packages/engine/src/odin-skill-rows.ts'),
      exp: await import('/packages/engine/src/experiments.ts'),
      raid: await import('/packages/engine/src/raid-progression.ts'),
      geometry: await import('/packages/engine/src/geometry.ts'),
      numeric: await import('/packages/engine/src/numeric.ts'),
      band: await import('/packages/engine/src/odin-band.ts'),
      state: await import('/apps/web/src/native/game-app-state.ts'),
    };
    (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false);
    m.raid.setInvasionDials({ stream: false });
    window.g = g;
    window.t = t;
    window.zoomTo = (which) => {
      const widest = m.state.widestZoom(g),
        z = which === 'wide' ? widest : which === 'close' ? (window.closeZoom ?? 6) : widest * Math.pow(m.state.GameAppState.zoomStep, 5);
      g.camera.zoom = z;
      g.zoomGoal = z;
    };
    /** The screen box of tiles `points`, with room above for a figure. */
    window.boxOf = (points, above = 30, side = 26, below = 14) => {
      const c = g.camera, z = c.zoom, w = innerWidth, h = innerHeight;
      const s = points.map((p) => c.toScreen(m.geometry.project(p.x, p.y), w, h));
      const x0 = Math.min(...s.map((q) => q.x)) - side * z / 2.2, x1 = Math.max(...s.map((q) => q.x)) + side * z / 2.2,
        y0 = Math.min(...s.map((q) => q.y)) - above * z / 2.2, y1 = Math.max(...s.map((q) => q.y)) + below * z / 2.2;
      const x = Math.max(0, x0), y = Math.max(0, y0);
      return { x, y, width: Math.min(w, x1) - x, height: Math.min(h, y1) - y };
    };
    window.clear = () => {
      t.beasts.length = 0;
      t.folk.splice(1);
      m.perks.refreshPerks?.(t);
    };
    window.only = (on) => m.exp.setExperiments({ ...Object.fromEntries(Object.keys(m.exp.experimentDefaults()).map((k) => [k, false])), merge: true, ...on });
    /** A tree child of `type` (and, for a warrior, holding `weapon`) at tier `tier`, from tree `tree`. */
    window.unit = (type, tier, tree, at, weapon) => {
      for (let k = 0; k < 40; ++k) {
        const p = m.sprouts.makeSprout(t, tree, at, type);
        if (!weapon || m.equipment.combatItem(p)?.visual === weapon) {
          p.level = tier;
          p.position = { ...at };
          return p;
        }
        t.folk.splice(t.folk.indexOf(p), 1);
      }
      throw new Error('no ' + weapon);
    };
  });
  return { page, frames };
}
const shot = (page, file, box) => page.screenshot({ path: resolve(out, file), clip: box ?? undefined });

async function figures(browser) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 }),
    { page, frames } = await open(context);
  const kinds = ['worker', 'warrior', 'archer', 'mage', 'breaker'];
  for (const on of [false, true]) {
    const points = await page.evaluate(({ on, kinds }) => {
      only({ kindUpgrades: on });
      clear();
      window.closeZoom = 4.5;
      const odin = t.folk[0], c = window.lineupAt ?? { ...odin.position }, list = [];
      // Odin stands below the lineup; the camera keeps him in the middle.
      kinds.forEach((type, row) => {
        for (let col = 0; col < 6; ++col) {
          const tier = (col % 3) + 1, tree = col < 3 ? 0 : 1,
            at = { x: c.x + (col - 2.5) * 0.62 + (row - 2) * 0.62, y: c.y - (col - 2.5) * 0.62 + (row - 2) * 0.62 },
            p = unit(type, tier, tree, at, type === 'warrior' ? ['spear', 'sword', 'axe'][col % 3] : undefined);
          p.activity = m.person.Activity.Fighting;
          p.ready = 1e9;
          list.push(at);
        }
      });
      // Enough to make a crowd at a wide zoom, out of the picture.
      for (let i = 0; i < 30; ++i) m.sprouts.makeSprout(t, 0, { x: c.x + 9, y: c.y + 9 }, 'worker').ready = 1e9;
      odin.position = { x: c.x + 2.2, y: c.y + 2.2 };
      window.lineupAt = c;
      m.perks.refreshPerks(t);
      g.paused = true;
      return list;
    }, { on, kinds });
    for (const zoom of ['close', 'usual', 'wide']) {
      await page.evaluate((z) => zoomTo(z), zoom);
      await frames(24);
      const box = await page.evaluate((pts) => boxOf(pts), points),
        file = `figures-${on ? 'on' : 'off'}-${zoom}.png`;
      await shot(page, file, box);
      index.figures.push({ file, on, zoom });
    }
    console.log('figures', on);
  }
  await context.close();
}

const skillScenes = [
  { skill: 'charge', type: 'warrior', weapon: 'spear', tier: 2 },
  { skill: 'glide', type: 'warrior', weapon: 'sword', tier: 2 },
  { skill: 'riposte', type: 'warrior', weapon: 'sword', tier: 3, loose: true, near: true },
  { skill: 'leap', type: 'warrior', weapon: 'axe', tier: 3 },
  { skill: 'slam', type: 'breaker', tier: 2 },
  { skill: 'lift', type: 'breaker', tier: 3, near: true },
  { skill: 'pin', type: 'archer', tier: 2, far: true },
  { skill: 'storm', type: 'archer', tier: 3, far: true },
  { skill: 'runner', type: 'mage', tier: 2 },
  { skill: 'hammer', type: 'mage', tier: 3, far: true },
  { skill: 'timber', type: 'worker', tier: 2, work: true },
];
async function skills(browser) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 }),
    { page, frames } = await open(context);
  for (const scene of skillScenes.filter((sc) => !process.env.ONLY || sc.skill === process.env.ONLY))
    for (const zoom of ['close', 'usual']) {
      const cast = await page.evaluate(({ scene }) => {
        only({ kindUpgrades: true });
        clear();
        const odin = t.folk[0], c = { ...odin.position },
          at = t.grid.nearestWalkable({ x: c.x - 3, y: c.y - 1 }),
          p = unit(scene.type, scene.tier, 0, at, scene.weapon);
        p.activity = m.person.Activity.Fighting;
        p.ready = 0;
        const gap = scene.near ? 1.1 : scene.far ? 4.2 : 2.6, ranks = Array.from({ length: 7 }, () => m.combat.MonsterRank.Grunt),
          foes = scene.work ? [] : m.monsters.sendRanks(t, 0, ranks);
        foes.forEach((f, i) => {
          f.position = { x: at.x + gap * 0.71 + (i % 3) * 0.45 + 0.1 * i, y: at.y - gap * 0.71 + Math.floor(i / 3) * 0.45 - 0.3 };
          f.path = [];
          // Nobody falls, so Odin gains no level and the cards never stand over the scene.
          f.health = 1e4;
          if (!scene.loose) m.rows.holdFast(f, t.time + 30);
        });
        if (scene.work) {
          // Felling the tree nearest it.
          p.activity = m.person.Activity.Felling;
        }
        m.perks.refreshPerks(t);
        g.paused = true;
        window.closeZoom = 4;
        // Odin stands below the scene, out of reach of it; the camera keeps him in the middle.
        odin.position = t.grid.nearestWalkable({ x: at.x + gap * 0.36 + 2.2, y: at.y - gap * 0.36 + 2.2 });
        // Play on until its cast of this skill begins.
        const before = m.skills.kindCasts(t).length ? m.skills.kindCasts(t).at(-1).serial : -1;
        for (let k = 0; k < 600; ++k) {
          t.advance(1 / 60);
          if (scene.work) p.activity = m.person.Activity.Felling;
          if (!scene.loose) for (const f of foes) m.rows.holdFast(f, t.time + 30);
          const cast = m.skills.kindCasts(t).find((cc) => cc.serial > before && cc.skill === scene.skill && cc.person === p.id);
          if (cast) return { ...cast, foes: foes.map((f) => ({ ...f.position })) };
        }
        return null;
      }, { scene });
      if (!cast) {
        console.log('no cast', scene.skill);
        continue;
      }
      await page.evaluate((z) => zoomTo(z), zoom);
      const lastFall = cast.falls.length ? Math.max(...cast.falls.map((f) => f.at)) : cast.contact;
      const times = [cast.start + 0.04, (cast.start + cast.contact) / 2, cast.contact + 0.02, cast.contact + 0.2, Math.max(cast.contact + 0.5, lastFall + 0.05)];
      const pts = [cast.from, cast.to, ...cast.foes];
      const strip = [];
      for (const [i, when] of times.entries()) {
        await page.evaluate((when) => {
          // The world steps to `when`, drawn at 30 frames a second.
          while (t.time < when - 1e-6) {
            t.advance(Math.min(1 / 30, when - t.time));
            goldfantasy.host.render((window.clock += 1 / 30));
          }
          goldfantasy.host.render((window.clock += 1 / 60));
        }, when);
        if (process.env.PROBE) console.log(await page.evaluate(() => t.beasts.map((b) => m.skills.liftOf(t, b).toFixed(2)).join(',')));
        const box = await page.evaluate((pts) => boxOf(pts, 70, 40, 18), pts),
          file = `skill-${scene.skill}-${zoom}-${i}.png`;
        await shot(page, file, box);
        strip.push({ file, t: +(when - cast.start).toFixed(2) });
      }
      index.skills.push({ skill: scene.skill, tier: scene.tier, zoom, strip });
      console.log('skill', scene.skill, zoom);
    }
  await context.close();
}

async function crowd(browser) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 }),
    { page, frames } = await open(context);
  for (const on of [false, true]) {
    await page.evaluate(({ on }) => {
      only({ kindUpgrades: on });
      clear();
      const odin = t.folk[0], at = odin.position, kinds = ['worker', 'warrior', 'archer', 'mage', 'breaker'];
      for (let i = 0; i < 160; ++i) {
        const a = i * 2.39996, r = 0.9 + 0.36 * Math.sqrt(i);
        const p = m.sprouts.makeSprout(t, i % 2, t.grid.nearestWalkable({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r }), kinds[1 + (i % 4)]);
        const u = m.numeric.hash01(5, i, 77);
        p.level = u < 0.6 ? 1 : u < 0.88 ? 2 : 3;
      }
      m.perks.refreshPerks(t);
      m.band.setShare(t, 1);
      const ranks = Array.from({ length: 240 }, (_, i) => (i % 10 === 0 ? m.combat.MonsterRank.Brute : i % 3 ? m.combat.MonsterRank.Swarmer : m.combat.MonsterRank.Grunt));
      m.monsters.sendRanks(t, 0, ranks).forEach((f, i) => {
        const a = i * 2.39996, r = 5.5 + 0.3 * Math.sqrt(i);
        f.position = (t.home.open ?? t.grid).nearestWalkable({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r });
        f.path = [];
        // Tougher than the stream's, so the fight lasts the few seconds captured.
        f.health *= 12;
      });
      g.paused = true;
    }, { on });
    for (const zoom of ['usual', 'wide']) {
      await page.evaluate((z) => zoomTo(z), zoom);
      for (let k = 0; k < 4; ++k) {
        await page.evaluate(() => {
          for (let i = 0; i < 24; ++i) {
            t.advance(1 / 30);
            // Levels are taken at once: the cards would stand over the fight.
            for (let k = 0; k < 20 && m.perks.perkOffer(t); ++k) if (!m.perks.takeOffered(t, 0)) break;
            goldfantasy.host.render((window.clock += 1 / 30));
          }
        });
        const file = `crowd-${on ? 'on' : 'off'}-${zoom}-${k}.png`;
        await shot(page, file);
        index.crowd.push({ file, on, zoom, k });
      }
    }
    console.log('crowd', on);
  }
  await context.close();
}

try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  if (want('figures')) await figures(browser);
  if (want('skills')) await skills(browser);
  if (want('crowd')) await crowd(browser);
  await writeFile(resolve(out, `index-${modes.join('-') || 'all'}.json`), JSON.stringify(index, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
