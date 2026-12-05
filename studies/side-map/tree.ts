// The World Tree's branch against the land round its foot, on the screen: a character a cell, `B` where the branch
// lies over sea or the land beyond, `X` where it would lie over walkable ground in play.
// node studies/side-map/run.mjs tree <1|2> <seeds...>
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { isWater, Terrain } from '../../packages/engine/src/world-types';
import { point, project } from '../../packages/engine/src/geometry';
import { worldTreeFoot } from '../../packages/engine/src/world-tree-bough';
import { branchCovers, branchPlan } from '../../packages/native-renderer/src/world-tree';

const args = process.argv.slice(2), which = args[0], seeds = args.slice(1).map(Number);
setExperiments({ ...experimentDefaults(), sideMap: which === '2' });
const cw = 40, ch = 20;
for (const seed of seeds) {
  const map = newOdinTown(seed).world, area = playArea(map), foot = worldTreeFoot(map)!, base = project(foot.x, foot.y),
    plan = branchPlan(map);
  console.log(`map ${which} seed ${seed}: foot ${foot.x.toFixed(1)},${foot.y.toFixed(1)} plan ${JSON.stringify(plan)}`);
  // Screen to tile: project is x = (tx - ty) * 32, y = (tx + ty) * 16 (geometry.ts).
  const o = project(0, 0), ux = project(1, 0).x - o.x, uy = project(1, 0).y - o.y, vx = project(0, 1).x - o.x, vy = project(0, 1).y - o.y,
    det = ux * vy - vx * uy;
  for (let row = -60; row <= 12; ++row) {
    let line = '';
    for (let col = -55; col <= 40; ++col) {
      const sx = base.x + col * cw, sy = base.y + row * ch, dx = sx - o.x, dy = sy - o.y,
        tx = (dx * vy - vx * dy) / det, ty = (ux * dy - dx * uy) / det, x = Math.floor(tx), y = Math.floor(ty);
      let k = ' ';
      if (x >= 0 && y >= 0 && x < map.width() && y < map.height()) {
        const t = map.at(x, y), play = area.inside[y * area.width + x] && !isWater(t.terrain);
        k = isWater(t.terrain) ? '~' : t.terrain === Terrain.Mountain ? '^' : play ? 'p' : '.';
        if (branchCovers(base, point(sx, sy), 0, plan)) k = play ? 'X' : 'B';
      }
      if (row === 0 && col === 0) k = 'O';
      line += k;
    }
    console.log(line);
  }
}
