// Time for a crew to lay a road: seed 5, a tent, N workers, a road of `tiles` from the tent across open ground and
// through a few trees, or (--free) a road touching nothing. Prints the finish time and where the crew spent its time.
//   node studies/road-jitter/run.mjs ../road-finish/finish [workers] [tiles] [--free] [--dir=x,y]
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { add, point } from '../../packages/engine/src/geometry';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { Activity } from '../../packages/engine/src/person';
import { wildTrees } from '../../packages/engine/src/world-map';

const args = process.argv.slice(2),
  nums = args.filter((a) => /^\d+$/.test(a)).map(Number),
  workers = nums[0] ?? 5,
  tiles = nums[1] ?? 15,
  free = args.includes('--free'),
  fromFire = args.includes('--fire'),
  dt = 1 / 60;
setInvasionDials({ stream: false });
const town = newOdinTown(5),
  camp = town.world.camp(),
  odin = odinOf(town)!;
town.beasts = [];
town.told.push('perk:set:campfire', 'perk:set:roads');
const tent = new Building(town.nextId++, Structure.Tent, town.grid.nearestWalkable(camp), 0, 0);
tent.village = 0;
tent.progress = 1;
if (!fromFire) town.placed.push(tent);
++town.changes;
if (!args.includes('--poor')) Object.assign(town.stock(0), new Resources(400, 200, 200, 200, 0, 200, 50, 50));
const door = fromFire ? town.buildings()[0].door() : tent.door();
const origin = free ? add(door, point(4, -4)) : door;
let best: { dx: number; dy: number; trees: number } | null = null;
for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
  const len = Math.hypot(dx, dy);
  let ok = true, trees = 0;
  for (let s = 1; s <= tiles; ++s) {
    const at = add(origin, point((dx / len) * s, (dy / len) * s));
    if (!town.grid.walkable(at) && wildTrees(town.world, Math.floor(at.x), Math.floor(at.y)) <= 0) ok = false;
    if (wildTrees(town.world, Math.floor(at.x), Math.floor(at.y)) > 0) ++trees;
  }
  if (ok && (!best || Math.abs(trees - 4) < Math.abs(best.trees - 4))) best = { dx: dx / len, dy: dy / len, trees };
}
const dirArg = args.find((a) => a.startsWith('--dir='))?.split('=')[1]?.split(',').map(Number);
const head = dirArg ? { dx: dirArg[0] / Math.hypot(dirArg[0], dirArg[1]), dy: dirArg[1] / Math.hypot(dirArg[0], dirArg[1]), trees: -1 } : best ?? { dx: 1, dy: 0, trees: 0 };
odin.position = town.grid.nearestWalkable(add(door, point(-2, 2)));
for (let i = 0; i < workers; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(add(door, point(Math.cos(i) * 1.5, Math.sin(i) * 1.5))), 'worker');
town.tick(0);
const late = Number(args.find((a) => a.startsWith('--late='))?.split('=')[1] ?? 0);
for (let w = 0; w < late; w += dt) town.advance(dt);
if (late) console.log('before staking: ' + town.folk.filter((p) => p !== odin).map((p) => Activity[p.activity] + (p.inside >= 0 ? '(in)' : '')).join(' '));
const start = free ? origin : add(door, point(head.dx * 0.6, head.dy * 0.6)), end = add(origin, point(head.dx * tiles, head.dy * tiles));
if (!town.buildRoad([sharpAnchor(start), sharpAnchor(end)])) throw Error('road refused: ' + town.canBuildRoad([sharpAnchor(start), sharpAnchor(end)]).reason);
const road = town.roads().roads().at(-1)!;
console.log(`${free ? 'free ' : ''}road of ${tiles} tiles toward (${head.dx.toFixed(2)}, ${head.dy.toFixed(2)}) through ${head.trees} tree tiles, ${workers} workers, parent ${road.parent} start ${road.constructionStart}`);
const crew = town.folk.filter((p) => p !== odin);
const acts = new Map<string, number>();
let t = 0, lastBuilt = 0, lastPrint = 0;
for (; t < 400 && road.built < 1; t += dt) {
  town.advance(dt);
  for (const p of crew) { const k = `${Activity[p.activity]}/${Activity[p.task]}`; acts.set(k, (acts.get(k) ?? 0) + dt); }
  if (t - lastPrint >= 10) {
    lastPrint = t;
    console.log(`  t=${t.toFixed(0)} built ${road.built.toFixed(2)} ${crew.map((p) => Activity[p.activity][0] + Activity[p.activity].slice(1, 4)).join(' ')}`);
  }
  lastBuilt = road.built;
}
console.log(`built ${road.built.toFixed(2)} in ${t.toFixed(1)} s`);
for (const [k, v] of [...acts].sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${(v / workers).toFixed(1)} s each`);
void lastBuilt;
