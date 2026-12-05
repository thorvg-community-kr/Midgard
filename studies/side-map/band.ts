// Map 3's band (`longMap`): its length and depth along it, in tiles of the screen's measure and in screen pixels, for
// `node studies/side-map/run.mjs band <seeds...>`.
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { browOf, browUV } from '../../packages/engine/src/brow-shape';
import { Structure } from '../../packages/engine/src/building-catalog';
import { odinOf } from '../../packages/engine/src/odin-player';

// `--map=4` measures Map 4, the stage; Map 3 otherwise.
const stage = process.argv.includes('--map=4');
setExperiments({ ...experimentDefaults(), longMap: !stage, stageMap: stage });
for (const seed of process.argv.slice(2).filter((a) => !a.startsWith('--')).map(Number)) {
  const town = newOdinTown(seed), map = town.world, area = playArea(map), brow = browOf(map)!;
  const cols = new Map<number, [number, number]>();
  for (let cell = 0; cell < area.inside.length; ++cell) {
    if (!area.inside[cell]) continue;
    const { u, v } = browUV(brow, (cell % area.width) + 0.5, Math.floor(cell / area.width) + 0.5), k = Math.round(u / 2);
    const was = cols.get(k) ?? [Infinity, -Infinity];
    cols.set(k, [Math.min(was[0], v), Math.max(was[1], v)]);
  }
  const keys = [...cols.keys()].sort((a, b) => a - b), depths = keys.slice(2, -2).map((k) => cols.get(k)![1] - cols.get(k)![0] + 1);
  const length = (keys[keys.length - 1] - keys[0]) * 2 + 2, tops = keys.map((k) => cols.get(k)![0]), bottoms = keys.map((k) => cols.get(k)![1]);
  // One `u` is 45.25 screen pixels across at zoom 1 and one `v` 22.6 down; a screen tile is 64 by 32.
  const px = (v: number) => (v * 22.63).toFixed(0);
  console.log(`seed ${seed}: length ${length} u = ${(length / Math.SQRT2).toFixed(0)} screen tiles (${(length * 45.25).toFixed(0)} px); depth min ${Math.min(...depths).toFixed(1)} mean ${(depths.reduce((a, b) => a + b, 0) / depths.length).toFixed(1)} max ${Math.max(...depths).toFixed(1)} v = ${(Math.min(...depths) / Math.SQRT2).toFixed(1)}-${(Math.max(...depths) / Math.SQRT2).toFixed(1)} screen tiles; band spans ${px(Math.min(...tops))} to ${px(Math.max(...bottoms))} px about the start; start at ${((0 - keys[0] * 2) / length * 100).toFixed(0)}% along`);
  // The first night: the given fire, and the trees within six tiles of Odin's start to give life.
  const odin = odinOf(town)!, fire = town.placed.find((b) => b.kind === Structure.Campfire);
  let near = 0;
  for (let y = 0; y < map.height(); ++y) for (let x = 0; x < map.width(); ++x)
    if (map.at(x, y).trees && Math.hypot(x + 0.5 - odin.position.x, y + 0.5 - odin.position.y) <= 6) ++near;
  const f = fire && browUV(brow, fire.center.x, fire.center.y);
  console.log(`   fire at u ${f?.u.toFixed(1)} v ${f?.v.toFixed(1)}; ${near} trees within six tiles of the start`);
}

