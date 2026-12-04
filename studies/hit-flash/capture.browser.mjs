// A struck tree child's flash and knock-back (`hitReaction` in `hit-response.ts`, laid by `moveSprout` and the depth
// pass) in the real app on the Combat Simulator's field: every frame of 40 around blows on a held line, a small
// skirmish and a crowd (the crowd cut and its cached pictures), close and at the usual zoom, on a desktop and a phone.
// Each frame records the cut every struck child was drawn in and whether it was pale.
//   node studies/hit-flash/capture.browser.mjs [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : '/tmp/claude-1000/s/555682106192/scratchpad/hit-flash');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', cacheDir: resolve('.vite-hitflash'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const sets = [], errors = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const views = {
    desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  };
  for (const [viewName, options] of Object.entries(views)) {
    const page = await browser.newPage(options);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=first-one`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy && (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town, undefined, { timeout: 180000 });
    await page.evaluate(async () => {
      goldfantasy.host.stop();
      window.clock = 100;
      window.m = {
        sprouts: await import('/packages/engine/src/sprouts.ts'),
        geometry: await import('/packages/engine/src/geometry.ts'),
        monsters: await import('/packages/engine/src/town-monsters.ts'),
        combat: await import('/packages/engine/src/combat-events.ts'),
        exp: await import('/packages/engine/src/experiments.ts'),
      };
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
      g.paused = true;
      window.odin = t.folk.find((p) => p.name === 'Odin');
      window.mid = t.grid.nearestWalkable({ x: t.map().width() / 2, y: t.map().height() / 2 });
    });
    /** `children` tree children in ranks facing `foes` grunts and swarmers, Odin at the line's end. */
    const stage = (children, foeCount) => page.evaluate(({ children, foeCount }) => {
      const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town, R = m.combat.MonsterRank;
      m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: false });
      t.told = t.told.filter((e) => !e.startsWith('round:'));
      t.told.push('round:2');
      t.folk.splice(0, t.folk.length, odin);
      t.beasts.length = 0;
      const at = (along, across) => ({ x: mid.x + (along + across) / Math.SQRT2, y: mid.y + (across - along) / Math.SQRT2 });
      const ranks = Math.max(1, Math.ceil(children / 12)), per = Math.ceil(children / ranks);
      odin.position = at(-0.6 - ranks * 0.5, -per * 0.3 - 0.8);
      odin.path = [];
      for (let i = 0; i < children; ++i)
        m.sprouts.makeSprout(t, i % 3, mid, i % 2 ? 'warrior' : 'worker').position = at(-0.6 - Math.floor(i / per) * 0.5, (i % per - (per - 1) / 2) * 0.55);
      const foes = m.monsters.sendRanks(t, 0, Array.from({ length: foeCount }, (_, i) => (i % 3 ? R.Swarmer : R.Grunt)));
      const front = Math.min(per, foeCount);
      foes.forEach((f, i) => {
        f.position = at(-0.05 + Math.floor(i / front) * 0.45, (i % front - (front - 1) / 2) * (per * 0.55 / front));
        f.path = [];
        f.health = 1e4;
        f.ready = t.time + 0.05 + (i % 7) * 0.11;
      });
      window.line = t.folk.filter((q) => q !== odin).map((q) => ({ q, at: { ...q.position } }));
      window.odinAt = { ...odin.position };
      return foes.length;
    }, { children, foeCount });
    const view = (zoom) => page.evaluate((zoom) => {
      const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(mid.x, mid.y);
      g.camera.zoom = zoom;
      g.zoomGoal = zoom;
      g.camera.x = p.x - 10;
      g.camera.y = p.y - 6;
    }, zoom);
    /** One frame of one tick: the line held whole on its ground, the raiders free to strike. Returns who is struck. */
    const step = () => page.evaluate(() => {
      const game = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = game.town;
      for (const { q, at } of line) { q.position = { ...at }; q.health = 1; q.path = []; }
      odin.position = { ...odinAt };
      odin.health = 1;
      odin.path = [];
      t.advance(1 / 60);
      game.unitSeconds += 1 / 60;
      for (const c of [goldfantasy.app.combatControls, goldfantasy.app.app?.combatControls]) if (c) { c.results = false; c.open = false; }
      goldfantasy.host.render((window.clock += 1 / 60));
      const r = game.renderer, sprites = r.sprouts ?? r.state?.sprouts ?? r.s?.sprouts, cuts = {}, pale = {};
      let struck = 0, white = 0, pictured = 0;
      for (const h of t.hits()) {
        if (!h.onPerson || h.blocked || t.time - h.at > 0.2) continue;
        const sprite = sprites?.get(h.person);
        if (!sprite) continue;
        struck++;
        const cut = sprite.figure.size;
        cuts[cut] = (cuts[cut] ?? 0) + 1;
        if (sprite.paint.shade) { white++; pale[cut] = (pale[cut] ?? 0) + 1; }
      }
      for (const sprite of sprites?.values() ?? []) if (sprite.paint.drawing || sprite.paint.children?.[0]?.type === 'picture') pictured++;
      return { struck, white, cuts, pale, pictured, total: sprites?.size ?? 0 };
    });
    const cases = [
      ['skirmish', 6, 4, viewName === 'desk' ? [4.5, 2.46, 1.6] : [4.5, 2.2, 1.6]],
      ['crowd', 60, 45, viewName === 'desk' ? [4.5, 2.46] : [4.5, 2.2]],
    ];
    for (const [name, children, foes, zooms] of cases) {
      for (const zoom of zooms) {
        await stage(children, foes);
        await view(zoom);
        for (let i = 0; i < 24; ++i) await step();
        const files = [], notes = [];
        for (let i = 0; i < 40; ++i) {
          const note = await step();
          const file = `${viewName}-${name}-z${zoom}-${String(i).padStart(2, '0')}.png`;
          await page.screenshot({ path: resolve(out, file) });
          files.push(file);
          notes.push(note);
        }
        sets.push({ view: viewName, name, zoom, files, notes });
      }
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
await writeFile(resolve(out, 'frames.json'), JSON.stringify({ sets, errors }, null, 1));
for (const s of sets) {
  const cuts = {}, pale = {};
  let pictured = 0;
  for (const n of s.notes) {
    for (const [k, v] of Object.entries(n.cuts)) cuts[k] = (cuts[k] ?? 0) + v;
    for (const [k, v] of Object.entries(n.pale)) pale[k] = (pale[k] ?? 0) + v;
    pictured = Math.max(pictured, n.pictured);
  }
  console.log(`${s.view} ${s.name} z${s.zoom}: struck-frames by cut ${JSON.stringify(cuts)}, pale ${JSON.stringify(pale)}, most pictured ${pictured}/${s.notes[0].total}`);
}
console.log(`${errors.length} errors → ${out}`);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
