// A crew of eight building one site in the real app, filmed close up, with the counts of what the drawing shows:
// how often each builder's drawn facing turns, how far it is drawn walking, and whether it stands at its own place.
//   node studies/build-shuffle/capture.browser.mjs --label before|after [--scenes a,b]
// Scenes: `ordered` is the step-dust capture (everything delivered, the crew sent by an order); `tent` and `storehouse`
// are sites the crew takes up by itself with the materials in the stores and Odin near.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const root = resolve('.'),
  label = arg('label', 'after'),
  scenes = arg('scenes', 'ordered,tent,storehouse').split(','),
  out = resolve('artifacts/refactor/opus-buildshuffle', label),
  W = 960,
  H = 600;
await mkdir(out, { recursive: true });

const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  cacheDir: resolve(root, '.vite-buildshuffle'),
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
});
let browser;

const install = async () => {
  const [sprouts, band, catalog, models, raids, perks] = await Promise.all([
    import('/packages/engine/src/sprouts.ts'),
    import('/packages/engine/src/odin-band.ts'),
    import('/packages/engine/src/building-catalog.ts'),
    import('/packages/engine/src/town-models.ts'),
    import('/packages/engine/src/raid-progression.ts'),
    import('/packages/engine/src/odin-perks.ts'),
  ]);
  const { project } = await import('/packages/engine/src/geometry.ts');
  const { noteOdinInput } = await import('/packages/engine/src/odin-on-his-own.ts');
  const { siteRingSpot } = await import('/packages/engine/src/site-ring.ts');
  const { Activity } = await import('/packages/engine/src/person.ts');
  const game = () => goldfantasy.app.gameSession.game,
    town = () => game().town,
    odin = () => town().folk[0];
  const s = (window.study = {
    clock: window.walkClock,
    stage(kind) {
      const t = town(),
        o = odin();
      raids.setInvasionDials({ stream: false });
      t.beasts.length = 0;
      t.animals.length = 0;
      t.summonRaid = () => {};
      t.rewardExperience = () => {};
      t.folk.splice(1);
      const h = { x: t.world.camp().x + 4, y: t.world.camp().y };
      for (let y = Math.floor(h.y) - 20; y < h.y + 20; ++y)
        for (let x = Math.floor(h.x) - 20; x < h.x + 20; ++x)
          if (t.world.inside(x, y)) Object.assign(t.world.at(x, y), { trees: 0, revealed: true });
      t.editHour?.(11);
      ++t.changes;
      for (const id of ['set:homes', 'set:stores']) if (!perks.hasPerk?.(t, id)) perks.choosePerk(t, id);
      // A camp of its own stands, so that the stores hold what the site is built of (as in the engine's measure).
      if (!t.placed.some((b) => catalog.isSeat(b.kind) && b.built())) {
        if (!t.place(catalog.Structure.Tent, t.world.camp(), 0)) throw Error('no camp');
        t.placed.at(-1).progress = 1;
      }
      t.stock().wood = 200;
      t.stock().stone = 200;
      let b;
      if (kind === 'ordered') {
        b = new models.Building(t.nextId++, catalog.Structure.Lumberyard, t.grid.nearestWalkable({ x: h.x, y: h.y }), 0, 0);
        b.progress = 0.05;
        b.village = 0;
        b.materials.required = catalog.structureSpec(catalog.Structure.Lumberyard).cost;
        Object.assign(b.materials.delivered, { wood: 99, stone: 99 });
        t.placed.push(b);
      } else {
        const at = t.grid.nearestWalkable({ x: h.x, y: h.y });
        if (!t.place(kind === 'tent' ? catalog.Structure.Tent : catalog.Structure.Storehouse, at, 0)) throw Error('cannot place ' + kind);
        b = t.placed.at(-1);
      }
      ++t.changes;
      for (let i = 0; i < 8; ++i) sprouts.makeSprout(t, i % 4, t.grid.nearestWalkable({ x: b.center.x - 2 + (i % 4), y: b.center.y + 2.5 + Math.floor(i / 4) }), 'worker');
      for (const p of t.folk.slice(1)) p.wakeAt = -1;
      band.setShare(t, 0);
      const crew = t.folk.slice(1);
      if (kind === 'ordered') t.orderBuild(crew.map((p) => p.id), b.id);
      o.position = t.grid.nearestWalkable({ x: b.center.x - 5, y: b.center.y + 3 });
      o.path = [];
      game().camera.zoom = 6;
      game().paused = false;
      s.site = b;
      s.focus = { x: b.center.x, y: b.center.y + 1 };
      s.track = new Map();
      s.frameCount = 0;
      s.log = [];
      s.builtFrames = undefined;
    },
    look(at) {
      const g = game(),
        p = project(at.x, at.y);
      if (!s.pinned) {
        s.pinned = { x: p.x, y: p.y };
        for (const k of ['x', 'y']) Object.defineProperty(g.camera, k, { get: () => s.pinned[k], set: () => {}, configurable: true });
      }
      Object.assign(s.pinned, { x: p.x, y: p.y });
    },
    /** One frame of a 60 Hz tick, then counts what the drawing shows of each builder. */
    frame() {
      s.look(s.focus);
      // The player keeps a hand on Odin, so that he takes nothing up himself: only the crew is watched.
      noteOdinInput(town());
      goldfantasy.host.render((s.clock += 1 / 60));
      const t = town(),
        sprites = game().renderer.sprouts;
      // Only the building is counted: what the crew does once it stands is other work.
      if (s.site.built()) return void (s.builtFrames = s.builtFrames ?? s.frameCount);
      s.frameCount = (s.frameCount ?? 0) + 1;
      for (const p of t.folk.slice(1)) {
        const sprite = sprites.get(p.id);
        if (!sprite) continue;
        const k = s.track.get(p.id) ?? { side: sprite.facing.side, turns: 0, at: { ...p.position }, walked: 0, frames: 0, atPlace: 0, crew: 0 };
        if (sprite.facing.side !== k.side) ++k.turns;
        k.side = sprite.facing.side;
        k.walked += Math.hypot(p.position.x - k.at.x, p.position.y - k.at.y);
        k.at = { ...p.position };
        ++k.frames;
        if (p.task === Activity.Building && p.taskSite === s.site.id) {
          ++k.crew;
          const spot = siteRingSpot(t, p, s.site);
          if (spot && Math.hypot(p.position.x - spot.x, p.position.y - spot.y) < 0.05) ++k.atPlace;
        }
        s.track.set(p.id, k);
        if (s.frameCount % 30 === 0) (s.log ??= []).push([+(s.frameCount / 60).toFixed(1), p.id, p.activity, +p.position.x.toFixed(2), +p.position.y.toFixed(2), p.carrying]);
      }
    },
    frames(n) {
      for (let i = 0; i < n; ++i) s.frame();
    },
    counts() {
      const rows = [...s.track.values()];
      return {
        progress: +s.site.progress.toFixed(3),
        built: s.site.built(),
        builtAfterSeconds: s.builtFrames ? +(s.builtFrames / 60).toFixed(1) : null,
        facingTurns: rows.reduce((a, k) => a + k.turns, 0),
        walked: +rows.reduce((a, k) => a + k.walked, 0).toFixed(1),
        // Of the frames a builder was on the site's crew, the share it stood at its own place.
        shareAtPlace: +(rows.reduce((a, k) => a + k.atPlace, 0) / Math.max(1, rows.reduce((a, k) => a + k.crew, 0))).toFixed(3),
        log: s.log,
        perBuilder: rows.map((k) => ({ turns: k.turns, walked: +k.walked.toFixed(1), atPlace: k.atPlace, crew: k.crew, frames: k.frames })),
      };
    },
  });
};

try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const results = {};
  for (const scene of scenes) {
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 180000 });
    await page.evaluate(() => {
      if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
      goldfantasy.host.stop();
      window.walkClock = 100;
    });
    const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.walkClock += 0.16)); }, n);
    await frames(4);
    const start = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game').bounds);
    await page.mouse.click(start.x + start.w / 2, start.y + start.h / 2);
    await frames(8);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => { goldfantasy.host.render((window.walkClock += 0.05)); return goldfantasy.app.current === 'Game' && !!goldfantasy.app.gameSession?.game; }, undefined, { polling: 10, timeout: 60000 });
    await frames(28);
    await page.evaluate(async () => (await import('/apps/web/src/native/guide-preferences.ts')).setGuidePreference('cards', false));
    for (let i = 0; i < 8; i++) {
      const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
      if (!ok) break;
      await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
      await frames(2);
    }
    await page.mouse.move(W - 4, H - 4);
    await page.evaluate(install);
    await page.evaluate((scene) => study.stage(scene), scene);
    // Film the first 24 seconds at 15 frames a second of the 60 Hz game, every frame counted.
    const dir = resolve(out, scene);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    for (let k = 0; k < 360; ++k) {
      await page.evaluate(() => study.frames(4));
      await page.screenshot({ path: `${dir}/${String(k).padStart(3, '0')}.png` });
    }
    results[scene] = await page.evaluate(() => study.counts());
    console.log(label, scene, JSON.stringify({ ...results[scene], perBuilder: undefined, log: undefined }));
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '15', '-i', `${dir}/%03d.png`, '-loop', '0', '-quality', '75', `${dir}.webp`]);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${dir}/%03d.png`, '-vf', `select='not(mod(n\\,45))',scale=320:-1,tile=4x2`, '-frames:v', '1', `${dir}-strip.png`]);
    await rm(dir, { recursive: true, force: true });
    await context.close();
  }
  await writeFile(resolve(out, 'counts.json'), JSON.stringify(results, null, 1));
} finally {
  await browser?.close();
  await server.close();
}
