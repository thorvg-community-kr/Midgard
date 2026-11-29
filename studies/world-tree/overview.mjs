// Diagnostic views of the World Tree from a camera the player cannot hold (far wider than the game allows), on
// the preview game of a seed: node studies/world-tree/overview.mjs [OUT] [SEEDS]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startSession, bootGame, root } from '../../scripts/readme-media/capture-session.mjs';

const out = resolve(root, process.argv[2] ?? 'artifacts/refactor/opus-yggdrasil/before');
const seeds = (process.argv[3] ?? '5,11').split(',').map(Number);
await mkdir(out, { recursive: true });
const session = await startSession();
const notes = {};
try {
  for (const seed of seeds) {
    const page = await session.page(1200, 760);
    await bootGame(page, { width: 1200, height: 760, seed, hud: false });
    notes[seed] = await page.evaluate(async (hide) => {
      const { town, game } = media,
        { project } = await import('/packages/engine/src/geometry.ts'),
        { worldTreeFoot } = await import('/packages/engine/src/world-tree-bough.ts'),
        g = worldTreeFoot(town.map()),
        foot = project(g.x, g.y);
      town.titleShowcase = true;
      window.hideTree = hide;
      window.look = (dx, dy, zoom) => {
        game.camera.x = foot.x + dx;
        game.camera.y = foot.y + dy;
        game.camera.zoom = zoom;
        town.editHour(11);
        for (let i = 0; i < 8; i++) media.frame(0.05);
        // HIDE_TREE=1 shows the sea and shore without the World Tree, to see what lies under it.
        if (window.hideTree) {
          game.renderer.worldTreePaint.paint?.opacity(0);
          media.frame(0.05);
        }
      };
      // Whether the spot behind the trunk the review used shares land with the start.
      const start = town.world.camp(), behind = { x: 80.5, y: 39.5 };
      return { foot, sharesBehind: town.grid.sharesLand(start, behind), start };
    }, !!process.env.HIDE_TREE);
    for (const [name, dx, dy, zoom] of (process.env.LOOKS ? JSON.parse(process.env.LOOKS) : [
      ['overview-z0.35', 0, -300, 0.35],
      ['overview-z0.9', 0, -200, 0.9],
      ['overview-z1.4-foot', 100, 60, 1.4],
    ])) {
      await page.evaluate(([dx, dy, zoom]) => look(dx, dy, zoom), [dx, dy, zoom]);
      await page.screenshot({ path: resolve(out, `s${seed}-${name}.png`) });
    }
    await page.context().close();
  }
  console.log(JSON.stringify(notes), session.errors);
} finally {
  await session.close();
}
