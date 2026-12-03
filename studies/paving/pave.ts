// Stakes paving on finished roads at a mid-game dawn and follows whether the workers pave them.
//   node studies/foe-families/run.mjs ../paving/pave [day] [roads] [--calm]
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { startAtDay } from '../../packages/engine/src/day-start';
import { Structure } from '../../packages/engine/src/building-catalog';
import { add, point } from '../../packages/engine/src/geometry';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { Activity } from '../../packages/engine/src/person';
import { isSprout } from '../../packages/engine/src/sprouts';
import { unitTypeOf } from '../../packages/engine/src/unit-types';

const args = process.argv.slice(2), nums = args.filter((a) => /^\d+$/.test(a)).map(Number),
  day = nums[0] ?? 5, count = nums[1] ?? 4, dt = 1 / 60;
if (args.includes('--calm')) setInvasionDials({ stream: false });
const town = newOdinTown(5), odin = odinOf(town)!;
startAtDay(town, day);
const camp = town.world.camp();
// A quarry for the tool, then roads from the buildings, laid whole.
for (let r = 3; r < 16; ++r) {
  const at = add(camp, point(Math.cos(r) * r, Math.sin(r) * r)), { spot, check } = town.buildingSite(Structure.Quarry, at, 0);
  if (check.ok && town.place(Structure.Quarry, spot.center, spot.angle)) { town.placed.at(-1)!.progress = 1; town.placed.at(-1)!.health = 1; break; }
}
town.completeConstruction();
const homes = town.buildings().filter((b) => b.kind === Structure.Tent);
for (const b of homes) {
  if (town.roads().roads().length >= count) break;
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const s = add(b.door(), point(dx * 0.6, dy * 0.6)), e = add(b.door(), point(dx * 7, dy * 7));
    if (town.canBuildRoad([sharpAnchor(s), sharpAnchor(e)]).ok && town.buildRoad([sharpAnchor(s), sharpAnchor(e)])) break;
  }
}
for (const road of town.roads().roads()) { road.built = 1; road.materials.delivered.add(road.materials.required); }
town.roadChanged();
const late = Number(args.find((a) => a.startsWith('--late='))?.split('=')[1] ?? 0);
for (let w = 0; w < late; w += dt) town.advance(dt);
const paved: number[] = [];
for (const road of town.roads().roads()) {
  const c = town.canPave(road.id);
  if (c.ok && town.pave(road.id)) paved.push(road.id); else console.log('pave refused', c.reason);
}
const stock = town.stock();
console.log(`day ${day}: ${paved.length} roads to pave, stone ${stock.stone}, wood ${stock.wood}, workers ${town.folk.filter((p) => isSprout(p) && unitTypeOf(p) === 'worker').length}`);
let t = 0, next = 0, done = false;
const acts = new Map<string, number>();
while (t < Number(args.find((a) => a.startsWith('--for='))?.split('=')[1] ?? 240)) {
  town.advance(dt); t += dt;
  for (const p of town.folk) if (isSprout(p) && unitTypeOf(p) === 'worker') { const k = `${Activity[p.task]}/${Activity[p.activity]}`; acts.set(k, (acts.get(k) ?? 0) + dt); }
  if (t >= next) {
    next += 20;
    const roads = paved.map((id) => town.network.road(id)).map((r) => r ? (r.paved ? 'done' : r.paving.toFixed(2)) + (r.wear >= 1 ? '(torn)' : r.wear > 0 ? `(w${r.wear.toFixed(2)})` : '') : 'gone');
    console.log(`${t.toFixed(0)}s paving ${roads.join(' ')} stone ${town.stock().stone}`);
  }
  if (!done && paved.every((id) => town.network.road(id)?.paved)) { done = true; console.log(`all paved at ${t.toFixed(1)} s`); }
}
console.log([...acts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', '));
void odin;
