// The World Tree's small wood as the player sees it: the great branch at zoom 2.46 and 6 (bare, with the first leaf,
// four and eight places purified, and at night), wreath pieces bare, green and gold, and the title at 1920x1080 and
// 390x844, with the paint nodes each holds. node studies/world-tree/twigs.mjs [OUT] [SEED]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startSession, bootGame, root } from '../../scripts/readme-media/capture-session.mjs';

const out = resolve(root, process.argv[2] ?? 'artifacts/refactor/opus-twigs/before');
const seed = Number(process.argv[3] ?? 5);
await mkdir(out, { recursive: true });
const session = await startSession();
const notes = { seed };
try {
  const page = await session.page(1200, 760);
  await bootGame(page, { width: 1200, height: 760, seed, hud: false });
  notes.places = await page.evaluate(async () => {
    const { town, game } = media,
      { project } = await import('/packages/engine/src/geometry.ts'),
      { worldTreeFoot } = await import('/packages/engine/src/world-tree-bough.ts'),
      { firstSproutDeed } = await import('/packages/engine/src/odin-identity.ts'),
      seals = await import('/packages/engine/src/gate-seals.ts'),
      g = worldTreeFoot(town.map()),
      foot = project(g.x, g.y);
    town.titleShowcase = true;
    const places = town.world.dungeons().map((s, i) => (seals.sealable(s) ? i : -1)).filter((i) => i >= 0);
    const count = (node) => 1 + (node.children ? node.children.reduce((n, c) => n + count(c), 0) : 0);
    window.grow = (state) => {
      town.told = town.told.filter((t) => t !== firstSproutDeed);
      for (const i of places) town.depth[i] = 0;
      if (state !== 'bare') town.told.push(firstSproutDeed);
      const sealed = state === 'four' ? 4 : state === 'eight' ? 8 : 0;
      places.slice(0, sealed).forEach((i) => (town.depth[i] = seals.sealFloors));
    };
    window.look = (x, y, zoom, hour = 11) => {
      game.camera.x = x;
      game.camera.y = y;
      game.camera.zoom = zoom;
      town.editHour(hour);
      for (let i = 0; i < 8; i++) media.frame(0.05);
    };
    window.foot = foot;
    window.treeNodes = () => {
      const tree = game.renderer.worldTreeGrown;
      return { all: count(tree.body), upper: count(tree.upper), veil: count(tree.veil) };
    };
    window.pieceNodes = (i) => count(game.renderer.wreath.holders[i]);
    return places.length;
  });
  notes.tree = {};
  const branchViews = [
    ['z2.46-foot', 160, -120, 2.46],
    ['z2.46-arc', 700, -330, 2.46],
    ['z6-crotch', 40, -90, 6],
    ['z6-water', -150, 20, 6],
    ['z6-fork', 760, -300, 6],
    ['z6-spray', 260, -60, 6],
  ];
  for (const state of ['bare', 'leaf', 'four', 'eight']) {
    for (const [name, dx, dy, zoom] of branchViews) {
      await page.evaluate(([state, dx, dy, zoom]) => {
        grow(state);
        look(foot.x + dx, foot.y + dy, zoom);
      }, [state, dx, dy, zoom]);
      await page.screenshot({ path: resolve(out, `branch-${state}-${name}.png`) });
    }
    notes.tree[state] = await page.evaluate(() => treeNodes());
  }
  for (const [name, dx, dy, zoom] of branchViews.slice(0, 3)) {
    await page.evaluate(([dx, dy, zoom]) => {
      grow('eight');
      look(foot.x + dx, foot.y + dy, zoom, 23);
    }, [dx, dy, zoom]);
    await page.screenshot({ path: resolve(out, `branch-night-${name}.png`) });
  }
  // Two pieces of the wreath, each in its three states.
  notes.wreath = {};
  for (const k of [0, 1]) {
    for (const state of ['bare', 'green', 'gold']) {
      for (const zoom of [2.46, 6]) {
        const nodes = await page.evaluate(async ([k, state, zoom]) => {
          const { town, game } = media,
            seals = await import('/packages/engine/src/gate-seals.ts'),
            art = game.renderer.wreath ?? (look(foot.x, foot.y, 2.46), game.renderer.wreath),
            // The pieces nearest the founding shore that belong to a place.
            pieces = art.pieces.map((p, i) => ({ p, i })).filter(({ p }) => p.gate >= 0)
              .sort((a, b) => Math.hypot(a.p.bounds.x - foot.x, a.p.bounds.y - foot.y) - Math.hypot(b.p.bounds.x - foot.x, b.p.bounds.y - foot.y)),
            { p, i } = pieces[k * 3];
          grow(state === 'bare' ? 'bare' : 'leaf');
          if (state === 'gold') town.depth[p.gate] = seals.sealFloors;
          look(p.bounds.x + p.bounds.w / 2, p.bounds.y + p.bounds.h / 2, zoom);
          return pieceNodes(i);
        }, [k, state, zoom]);
        notes.wreath[`piece${k}-${state}`] = nodes;
        await page.screenshot({ path: resolve(out, `wreath${k}-${state}-z${zoom}.png`) });
      }
    }
  }
  await page.context().close();
  // The title, as the game opens.
  for (const [width, height] of [[1920, 1080], [390, 844]]) {
    const title = await session.page(width, height, `/?test&renderer=gl&seed=${seed}`);
    await title.waitForFunction(() => window.goldfantasy, undefined, { timeout: 120000 });
    await title.evaluate(() => {
      goldfantasy.host.stop();
      let clock = 1000;
      for (let i = 0; i < 40; i++) goldfantasy.host.render((clock += 50));
    });
    await title.screenshot({ path: resolve(out, `title-${width}x${height}.png`) });
    await title.context().close();
  }
  await writeFile(resolve(out, 'nodes.json'), JSON.stringify(notes, null, 1));
  console.log(JSON.stringify(notes), session.errors);
} finally {
  await session.close();
}
