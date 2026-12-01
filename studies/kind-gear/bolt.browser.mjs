// Thor's hammer (`kind-skill-fx.ts`, `skill-bolt`) on the Combat Simulator's field, grass and snow, alone and in a
// crowd, at the close, usual and widest zoom: a few drawings from just before the contact to the scorch.
//   node studies/kind-gear/bolt.browser.mjs <tag> [--out dir]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { listenLocal } from '../../scripts/readme-media/listen-local.mjs';

const tag = process.argv[2] ?? 'after',
  outAt = process.argv.indexOf('--out'),
  out = resolve(outAt >= 0 ? process.argv[outAt + 1] : 'artifacts/refactor/opus-skillfix/bolt');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
const shots = [];
try {
  await listenLocal(server);
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?test&renderer=gl&combat-simulator=crowd`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 180000 });
  await page.evaluate(() => { goldfantasy.host.stop(); window.clock = 100; });
  const frames = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += 1 / 30)); }, n);
  for (const ground of ['grass', 'snow'])
    for (const crowd of [false, true]) {
      await page.evaluate(async ({ ground }) => {
        const sim = await import('/apps/web/src/native/combat-simulator.ts');
        const app = goldfantasy.app;
        window.oldTown = (app.editorSession ?? app.gameSession)?.game?.town;
        app.combatSetup = { ...sim.presetSetup('crowd'), ground };
        app.requested = 'CombatSimulator';
      }, { ground });
      await frames(20);
      await page.waitForFunction(() => { goldfantasy.host.render((window.clock += 0.05)); const t = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession)?.game?.town; return !!t && t !== window.oldTown; }, undefined, { polling: 20, timeout: 60000 });
      await frames(10);
      const cast = await page.evaluate(async ({ crowd, ground }) => {
        const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
        const m = {
          sprouts: await import('/packages/engine/src/sprouts.ts'),
          person: await import('/packages/engine/src/person.ts'),
          skills: await import('/packages/engine/src/kind-skills.ts'),
          rows: await import('/packages/engine/src/odin-skill-rows.ts'),
          exp: await import('/packages/engine/src/experiments.ts'),
          geometry: await import('/packages/engine/src/geometry.ts'),
          monsters: await import('/packages/engine/src/town-monsters.ts'),
          combat: await import('/packages/engine/src/combat-events.ts'),
        };
        m.exp.setExperiments({ ...m.exp.experimentDefaults(), merge: true, kindUpgrades: true });
        window.m = m;
        // The snow field's own ground lies round its green middle: the scene stands on it there.
        const mid = t.grid.nearestWalkable({ x: t.map().width() / 2 + (ground === 'snow' ? 7 : 0), y: t.map().height() / 2 + (ground === 'snow' ? 7 : 0) });
        if (!crowd) {
          // Alone: the field's own sides leave; the town and its Odin stay.
          for (const p of t.folk) if (p.calling !== undefined && p.name !== 'Odin') p.position = { x: p.position.x + 40, y: p.position.y + 40 };
          t.beasts.length = 0;
        }
        const at = t.grid.nearestWalkable({ x: mid.x - 3, y: mid.y + 3 }), mage = m.sprouts.makeSprout(t, 0, at, 'mage');
        mage.level = 3;
        mage.position = { ...at };
        mage.activity = m.person.Activity.Fighting;
        mage.ready = 0;
        const foes = m.monsters.sendRanks(t, 0, Array.from({ length: 6 }, () => m.combat.MonsterRank.Grunt));
        foes.forEach((f, i) => {
          f.position = { x: at.x + 3 + (i % 3) * 0.45, y: at.y - 3 + Math.floor(i / 3) * 0.45 };
          f.path = [];
          f.health = 1e4;
        });
        g.paused = true;
        for (let k = 0; k < 900; ++k) {
          for (const f of foes) m.rows.holdFast(f, t.time + 30);
          for (const p of t.folk) if (p !== mage && p.health > 0) p.health = Math.max(p.health, 0.5);
          if (!crowd) for (const p of t.folk) if (p !== mage && p.name !== 'Odin') p.path = [];
          mage.activity = m.person.Activity.Fighting;
          t.advance(1 / 60);
          const cast = m.skills.kindCasts(t).find((c) => c.skill === 'hammer' && c.person === mage.id);
          if (cast) return { contact: cast.contact, to: cast.to };
        }
        return null;
      }, { crowd, ground });
      if (!cast) {
        console.log('no cast', ground, crowd);
        continue;
      }
      // Every zoom sees the same cast: the world is stepped back to just before it for each.
      const state = await page.evaluate(() => (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game.town.time);
      for (const [i, when] of [cast.contact - 0.05, cast.contact + 0.02, cast.contact + 0.1, cast.contact + 0.6].entries()) {
        await page.evaluate((when) => {
          const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, t = g.town;
          while (t.time < when - 1e-6) {
            t.advance(Math.min(1 / 30, when - t.time));
            goldfantasy.host.render((window.clock += 1 / 30));
          }
          goldfantasy.host.render((window.clock += 1 / 60));
        }, when);
        for (const zoom of ['close', 'usual', 'wide']) {
          await page.evaluate(({ zoom, to }) => {
            const g = (goldfantasy.app.editorSession ?? goldfantasy.app.gameSession).game, p = m.geometry.project(to.x, to.y);
            g.camera.zoom = zoom === 'close' ? 10 : zoom === 'usual' ? 3.2 : 2;
            g.zoomGoal = g.camera.zoom;
            g.camera.x = p.x;
            g.camera.y = p.y - 20;
            goldfantasy.host.render(window.clock);
          }, { zoom, to: cast.to });
          const file = `${tag}-${ground}-${crowd ? 'crowd' : 'alone'}-${zoom}-${i}.png`;
          await page.screenshot({ path: resolve(out, file), clip: { x: 340, y: 100, width: 600, height: 560 } });
          shots.push({ file, ground, crowd, zoom, i });
        }
      }
      console.log('done', ground, crowd, state);
    }
  await writeFile(resolve(out, `${tag}.json`), JSON.stringify(shots));
} finally {
  await browser?.close();
  await server.close();
}
