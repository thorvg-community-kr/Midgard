// Pictures of the World Tree for the contact sheet: node studies/world-tree/capture.mjs
// then python3 studies/world-tree/sheet.py. Headless Chromium on the real GPU, its own Vite server.
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startSession, bootGame, root } from '../../scripts/readme-media/capture-session.mjs';

const out = resolve(root, 'artifacts/refactor/tree/shots');
await mkdir(out, { recursive: true });
const session = await startSession();
const shot = (page, name) => page.screenshot({ path: resolve(out, name + '.png') });
try {
  // The game as the player meets it: the arrival opened wide and the first frame.
  for (const [name, width, height] of [
    ['desk', 1200, 760],
    ['phone', 390, 780],
  ]) {
    if (process.argv[2] === 'world') break;
    const page = await session.page(width, height, '/?test&renderer=gl&seed=5');
    await page.waitForFunction(() => window.goldfantasy, undefined, { timeout: 100000 });
    await page.evaluate(() => {
      goldfantasy.host.stop();
      window.clock = Math.max(0, goldfantasy.app.lastFrame || 0);
      window.frames = (n, dt = 0.16) => {
        for (let i = 0; i < n; i++) goldfantasy.host.render((window.clock += dt));
      };
      frames(4);
    });
    const r = await page.evaluate(() => goldfantasy.app.overlay.controls.find((c) => c.enabled && c.id === 'new-game')?.bounds);
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await page.evaluate(() => frames(8));
    await page.keyboard.press('Escape');
    if (name === 'desk') {
      await page.evaluate(() => {
        for (let i = 0; i < 200 && !goldfantasy.app.arrival; i++) frames(1, 0.05);
        frames(10, 0.05);
      });
      await shot(page, 'arrival');
    }
    await page.evaluate(() => {
      for (let i = 0; i < 400; i++) {
        frames(1);
        if (goldfantasy.app.current === 'Game' && goldfantasy.app.intro === 'None' && !goldfantasy.app.arrival) break;
      }
      frames(6);
    });
    await shot(page, name + '-first');
    if (name === 'desk') {
      // The first people are made: the leaf's line comes to the notice feed (its timers run on the wall clock).
      await page.evaluate(async () => {
        const { createFirstPeople } = await import('/packages/engine/src/odin-player.ts');
        createFirstPeople(goldfantasy.app.gameSession.game.town);
        frames(4, 0.05);
      });
      for (let i = 0; i < 10; i++) {
        await page.waitForTimeout(150);
        await page.evaluate(() => frames(1, 0.05));
      }
      await shot(page, 'notice');
    }
    await page.context().close();
  }
  // The world alone, the camera where the picture needs it.
  const page = await session.page(1200, 760);
  await bootGame(page, { width: 1200, height: 760, seed: 5, hud: false });
  const info = await page.evaluate(async () => {
    const { town, game } = media,
      E = {
        ...(await import('/packages/engine/src/geometry.ts')),
        ...(await import('/packages/engine/src/world-types.ts')),
        ...(await import('/packages/engine/src/odin-identity.ts')),
        ...(await import('/packages/engine/src/world-tree-bough.ts')),
      },
      at = town.map().giant().center(),
      foot = E.project(at.x, at.y);
    window.foot = foot;
    window.E = E;
    window.look = (dx, dy, zoom, hour) => {
      game.camera.x = foot.x + dx;
      game.camera.y = foot.y + dy;
      game.camera.zoom = zoom;
      if (hour !== undefined) town.editHour(hour);
      for (let i = 0; i < 6; i++) media.frame(0.05);
    };
    window.grow = (leaf, places) => {
      const deed = 'odin-first-people';
      town.told = town.told.filter((key) => key !== deed);
      if (leaf) town.told.push(deed);
      // The preview settlement has no Odin and so has its people; for the bare bough one of them stands in for him.
      window.past ??= town.folk[0].past;
      town.folk[0].past = leaf ? window.past : E.odinPast;
      // Keeps the camera where the picture puts it while he stands in.
      town.titleShowcase = !leaf;
      let n = 0;
      town.map().dungeons().forEach((site, index) => {
        if (site.kind === E.DungeonKind.GiantHall || site.kind === E.DungeonKind.Return) return;
        town.depth[index] = n++ < places ? 3 : 0;
      });
    };
    return { odin: !!E.odinOf(town), hour: town.dayFraction() * 24, camera: { ...game.camera }, growth: E.boughGrowth(town) };
  });
  console.log(JSON.stringify(info));
  const view = async (name, leaf, places, dx, dy, zoom, hour = 11) => {
    await page.evaluate(([leaf, places, dx, dy, zoom, hour]) => {
      grow(leaf, places);
      look(dx, dy, zoom, hour);
      // Past the opening of a new leaf.
      for (let i = 0; i < 60; i++) media.frame(0.05);
    }, [leaf, places, dx, dy, zoom, hour]);
    await shot(page, name);
  };
  // The widest zoom the game allows, from Odin's start, from the beach and from the far end of the shore.
  await view('wide-start', true, 4, 64, 224, 0.6);
  await view('wide-beach', true, 4, 64, 110, 0.6);
  await view('wide-far', true, 4, 64, 760, 0.6);
  await view('state-bare', false, 0, 200, -260, 0.6);
  await view('state-leaf', true, 0, 200, -260, 0.6);
  await view('state-four', true, 4, 200, -260, 0.6);
  await view('state-eight', true, 8, 200, -260, 0.6);
  await view('dusk-four', true, 4, 200, -260, 0.6, 19.5);
  await view('night-four', true, 4, 200, -260, 0.6, 1);
  await view('usual-start', true, 4, 64, 224, 1.4);
  await view('usual-roots', true, 4, 0, -60, 1.4);
  await view('close-roots', true, 4, -120, 0, 3);
  await view('close-east-root', true, 4, 420, 10, 3);
  await view('close-bark', true, 4, 0, -640, 3);
  await view('close-flank', true, 8, 330, -560, 3);
  await view('close-leaf', true, 8, 940, -100, 3);
  await view('high-trunk', true, 4, 0, -2400, 0.6);
  // A hover on the trunk names it.
  const picked = await page.evaluate(() => {
    grow(true, 4);
    look(0, -200, 0.6, 11);
    const hit = media.game.renderer.pick({ x: 600, y: 300 });
    return hit && { kind: hit.kind, id: hit.id };
  });
  console.log('picked', JSON.stringify(picked));
  await page.context().close();
  // Seed 11: Odin walks behind the trunk in the frost country. A resident stands in for him, set down by hand.
  const north = await session.page(1200, 760);
  await bootGame(north, { width: 1200, height: 760, seed: 11, hud: false });
  const behind = await north.evaluate(async () => {
    const { town, game } = media,
      { project } = await import('/packages/engine/src/geometry.ts'),
      { odinPast } = await import('/packages/engine/src/odin-identity.ts'),
      map = town.map(),
      g = map.giant().center(),
      foot = project(g.x, g.y);
    // A snow tree far up the column the trunk covers, and walkable ground just before it.
    let tree = null;
    for (let y = 0; y < map.height(); y++)
      for (let x = 0; x < map.width(); x++) {
        const at = project(x + 0.5, y + 0.5);
        if (map.at(x, y).trees > 0 && Math.abs(at.x - foot.x) < 200 && at.y < foot.y - 620 && (!tree || Math.abs(at.x - foot.x) < Math.abs(tree.at.x - foot.x))) tree = { x, y, at };
      }
    const odin = town.folk[0];
    odin.past = odinPast;
    town.editHour(11);
    game.camera.zoom = 1;
    window.stand = (dx) => {
      // Beside the tree on the screen: dx tiles along the screen's breadth.
      const spot = town.grid.nearestWalkable({ x: tree.x + 1.6 + dx, y: tree.y + 1.6 - dx });
      odin.position.x = spot.x;
      odin.position.y = spot.y;
      // His sight tells the engine the ground round him, as in play.
      town.advance(0.05);
      return { ...spot };
    };
    window.frames = (n) => {
      for (let i = 0; i < n; i++) media.frame(0.05);
    };
    window.pickTree = () => {
      // What a pointer on the snow tree finds, anywhere on its crown.
      const kinds = new Set();
      for (let dy = 0; dy >= -70; dy -= 7)
        for (let dx = -14; dx <= 14; dx += 7) {
          const hit = game.renderer.pick(game.camera.toScreen({ x: tree.at.x + dx, y: tree.at.y + dy }, 1200, 760));
          kinds.add(hit ? hit.kind : 'nothing');
        }
      return [...kinds];
    };
    return { tree, foot };
  });
  console.log('behind', JSON.stringify(behind));
  const walk = async (name, dx, n) => {
    const out = await north.evaluate(([dx, n]) => {
      const at = stand(dx);
      frames(n);
      return { at, pick: pickTree(), lifted: media.game.renderer.worldTree?.lifted };
    }, [dx, n]);
    console.log(name, JSON.stringify(out));
    await shot(north, name);
  };
  await walk('veil-before', 7, 80);
  await walk('veil-after', 0, 80);
  await walk('veil-during', 7, 3);
  console.log('errors', JSON.stringify(session.errors));
} finally {
  await session.close();
}
