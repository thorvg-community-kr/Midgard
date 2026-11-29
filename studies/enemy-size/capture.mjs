// Captures monsters beside tree children and Odin, in a tree-born game and in a game with residents.
// Run from the repository root: node studies/enemy-size/capture.mjs <label> [scene...]
// Writes artifacts/refactor/opus-enemysize/shots/<label>-<scene>-z<zoom>.png
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const [label = 'now', ...only] = process.argv.slice(2);
const out = resolve('artifacts/refactor/opus-enemysize/shots');
await mkdir(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;

// Each scene: who stands where, as offsets from Odin in tiles across (dx, to the right on screen) and down (dy).
const scenes = {
  // The first raiders: plain hounds of the nearest place against a few tree children.
  first: { residents: false, odin: [-2.4, 0.1], folk: [[-1.1, -0.4], [-1.2, 0.5], [-0.6, 0.1], [-0.8, 0.9]], beasts: [['Cave', 'Grunt', 0.4, -0.3], ['Cave', 'Grunt', 0.7, 0.6], ['Cave', 'Grunt', 1.4, 0]] },
  // Every kind in a row, by rank: tree child, then grunt, brute, spitter, swarmer, stalker.
  lineup: { residents: false, odin: [-4.6, 0.6], lineup: true },
  // A later group of the stream: brutes, swarmers and spitters against the band.
  mixed: {
    residents: false,
    odin: [-3.6, 0.2],
    folk: [[-2.4, -0.8], [-2.2, 0], [-2.5, 0.8], [-1.7, -0.4], [-1.6, 0.4], [-1.9, 1.2], [-1.4, -1.1], [-2.9, 0.4]],
    beasts: [['Cave', 'Brute', 0.6, -0.5], ['Cave', 'Brute', 0.9, 0.7], ['Cave', 'Swarmer', 0.1, 0.1], ['Cave', 'Swarmer', -0.2, -0.9], ['Cave', 'Swarmer', 0.2, 1.3], ['Cave', 'Swarmer', 1.5, 0.1], ['Cave', 'Spitter', 2.3, -0.6], ['Cave', 'Spitter', 2.5, 0.8], ['Crypt', 'Brute', 3.4, 0], ['Crypt', 'Grunt', 3.1, -1.2], ['Crypt', 'Spitter', 3.9, 1]],
  },
  // The first raiders biting: a few seconds of the fight, to see where they stand against a tree child.
  bite: { residents: false, fight: 2.5, odin: [-3.4, 0.1], folk: [[-0.9, -0.4], [-1, 0.5], [-0.4, 0.1], [-0.6, 0.9]], beasts: [['Cave', 'Grunt', 0.4, -0.3], ['Cave', 'Grunt', 0.7, 0.6], ['Cave', 'Grunt', 1.1, 0], ['Crypt', 'Grunt', 0.9, 1.2]] },
  // A guardian, a fragment of Ymir, with Odin and a few tree children.
  guardian: { residents: false, odin: [-1.6, 0.3], folk: [[-2.4, -0.4], [-2.6, 0.6], [-2.1, 1.1]], beasts: [['Cave', 'Guardian', 1.2, 0]] },
};
// The same scenes in a game with residents: kit residents in the tree children's places.
for (const name of Object.keys(scenes)) scenes[`residents-${name}`] = { ...scenes[name], residents: true };

try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const port = server.httpServer.address().port;
  for (const [name, scene] of Object.entries(scenes)) {
    if (only.length && !only.includes(name)) continue;
    const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log(name, 'page error', e.message));
    await page.goto(`http://127.0.0.1:${port}/?test&renderer=gl&seed=5`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.goldfantasy || document.querySelector('#startup-error'), undefined, { timeout: 100000 });
    // Out of the title into a new game: the saga is skipped and the land arrives.
    await page.evaluate(() => {
      goldfantasy.host.stop();
      window.clock = Math.max(0, goldfantasy.app.lastFrame || 0);
      for (let i = 0; i < 4; i++) goldfantasy.host.render((window.clock += 0.16));
    });
    const button = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
    await page.mouse.click(button.x + button.w / 2, button.y + button.h / 2);
    await page.evaluate(() => { for (let i = 0; i < 8; i++) goldfantasy.host.render((window.clock += 0.16)); });
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      for (let i = 0; i < 200 && !(goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None'); i++)
        goldfantasy.host.render((window.clock += 0.16));
      for (let i = 0; i < 10; i++) goldfantasy.host.render((window.clock += 0.16));
    });
    await page.evaluate(async (scene) => {
      if (!window.goldfantasy) throw Error(document.querySelector('#startup-error').textContent);
      const [person, ranks, sprouts, equipment] = await Promise.all([
        import('/packages/engine/src/person.ts'),
        import('/packages/engine/src/combat-events.ts'),
        import('/packages/engine/src/sprouts.ts'),
        import('/packages/engine/src/equipment.ts'),
      ]);
      const g = goldfantasy.app.gameSession.game, t = g.town, odin = t.folk[0];
      for (let i = 0; i < 4; ++i) goldfantasy.host.render((window.clock += 0.16));
      // Tiles across and down the screen from Odin's spot.
      const base = { ...odin.position };
      const at = (dx, dy) => t.grid.nearestWalkable({ x: base.x + dx / 2 + dy, y: base.y - dx / 2 + dy });
      if (scene.residents && !t.told.includes('odin-first-people')) t.told.push('odin-first-people');
      odin.position = at(...scene.odin);
      odin.path = [];
      const dungeons = t.world.dungeons(), made = [];
      const kinds = (await import('/packages/engine/src/world-types.ts')).DungeonKind;
      const borrowed = [];
      const lair = (kind) => {
        const value = kinds[kind];
        let i = dungeons.findIndex((d) => d.kind === value);
        if (i < 0) {
          // A kind this map lacks: a far place lends its index while the sprite is made.
          i = dungeons.length - 1 - borrowed.length;
          borrowed.push([i, dungeons[i].kind]);
          dungeons[i].kind = value;
        }
        return i;
      };
      const folk = (dx, dy, n) => {
        const spot = at(dx, dy);
        const p = scene.residents
          ? t.makePerson(person.Role.Resident, [person.Calling.Warrior, person.Calling.Ranger, person.Calling.Settler][n % 3], spot)
          : sprouts.makeSprout(t, n % 4, spot);
        if (scene.residents) t.folk.push(p);
        p.path = [];
        p.ordered = true;
        return p;
      };
      const beast = (kind, rank, dx, dy) => {
        const m = new person.Monster(t.nextMonster++, lair(kind), at(dx, dy));
        m.rank = ranks.MonsterRank[rank];
        m.ready = scene.fight ? t.clock() : t.clock() + 1e6;
        m.angry = !!scene.fight;
        m.health = m.vigor = 500;
        t.beasts.push(m);
        made.push(m);
        return m;
      };
      // Some gear from Odin's stock, so the tree children hold what they would.
      (scene.folk ?? []).forEach(([dx, dy], n) => folk(dx, dy, n));
      for (const [kind, rank, dx, dy] of scene.beasts ?? []) beast(kind, rank, dx, dy);
      if (scene.lineup) {
        const lairs = ['Cave', 'Crypt', 'Ruin', 'Portal', 'GiantHall'], order = ['Grunt', 'Brute', 'Spitter', 'Swarmer', 'Stalker'];
        lairs.forEach((kind, row) => {
          const dy = -2.2 + row * 1.1;
          folk(-3.3, dy, row);
          order.forEach((rank, i) => beast(kind, rank, -2.1 + i * 1.3, dy));
        });
      }
      for (const p of t.folk) t.reveal(p.position.x, p.position.y, 6);
      if (scene.fight) for (const p of t.folk) { p.ordered = false; p.health = 5; }
      for (let i = 0; i < (scene.fight ?? 0) * 10; ++i) {
        t.advance(0.1);
        if (i % 2 === 0) goldfantasy.host.render((window.clock += 0.1));
      }
      g.paused = true;
      window.stage = { base, made, borrowed };
      for (let i = 0; i < 6; ++i) goldfantasy.host.render((window.clock += 0.16));
      for (const [i, kind] of borrowed) dungeons[i].kind = kind;
      return null;
    }, scene);
    for (let i = 0; i < 6; i++) {
      const ok = await page.evaluate(() => goldfantasy.app.gameSession.game.context.controls.find((c) => c.enabled && c.id === 'guide-card/ok')?.bounds);
      if (!ok) break;
      await page.mouse.click(ok.x + ok.w / 2, ok.y + ok.h / 2);
      await page.evaluate(() => { for (let i = 0; i < 3; i++) goldfantasy.host.render((window.clock += 0.05)); });
    }
    await page.mouse.move(2, 400);
    for (const zoom of [2.46, 6]) {
      await page.evaluate(async (zoom) => {
        const { project } = await import('/packages/engine/src/geometry.ts');
        const g = goldfantasy.app.gameSession.game, t = g.town;
        // The view is held on the middle of the scene, not on Odin.
        const all = [...t.folk.map((p) => p.position), ...window.stage.made.map((m) => m.position)];
        const mid = project(all.reduce((a, p) => a + p.x, 0) / all.length, all.reduce((a, p) => a + p.y, 0) / all.length);
        for (let i = 0; i < 12; ++i) {
          g.camera.zoom = zoom;
          g.camera.x = mid.x;
          g.camera.y = mid.y - 8;
          goldfantasy.host.render((window.clock += 0.05));
        }
      }, zoom);
      const file = `${out}/${label}-${name}-z${zoom}.png`;
      const clip = zoom > 3 || scene.lineup ? { x: 0, y: 80, width: 1200, height: 600 } : { x: 250, y: 180, width: 700, height: 400 };
      await page.screenshot({ path: file, clip });
      console.log(file);
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
