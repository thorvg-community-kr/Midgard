// When does the band leave its work to come with Odin? A band of twelve settles and works its ground, then the player
// walks Odin in one of five ways. For each: how many left their work and when, counted from the first input.
//   studies/movement/run.sh band-leave
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { Structure } from '../../packages/engine/src/building-catalog';
import { distance, point, unproject, type Point } from '../../packages/engine/src/geometry';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { setShare } from '../../packages/engine/src/odin-band';
import { Activity } from '../../packages/engine/src/person';
import { wildTrees } from '../../packages/engine/src/world-map';
import type { UnitType } from '../../packages/engine/src/unit-types';

const dt = 1 / 60;
type Way = (t: number, odin: Point, ground: Point) => Point | null;
const screen = (x: number, y: number): Point => unproject(x, y);
const cases: { name: string; seconds: number; before?: (odin: Point, ground: Point) => Point; way: Way }[] = [
  { name: 'a tap', seconds: 3, way: (t) => (t < 0.15 ? screen(1, 0) : null) },
  { name: 'half a second away', seconds: 3, way: (t) => (t < 0.5 ? screen(1, 0) : null) },
  {
    name: 'toward the band',
    seconds: 3,
    // He stands three tiles off the ground first, then walks back to it.
    before: (_, ground) => point(ground.x + 3, ground.y),
    way: (t, odin, ground) => (t < 1.1 && distance(odin, ground) > 0.3 ? point(ground.x - odin.x, ground.y - odin.y) : null),
  },
  // Away, back, away again: each leg shorter than the second.
  { name: 'back and forth', seconds: 3.5, way: (t) => (t < 0.7 ? screen(1, 0) : t < 1.4 ? screen(-1, 0) : t < 2.1 ? screen(1, 0) : null) },
  { name: 'two seconds away', seconds: 3.5, way: (t) => (t < 2 ? screen(1, 0) : null) },
  // A round of about a tile and a half across, inside the crowd.
  { name: 'a circle inside', seconds: 4, way: (t) => (t < 3 ? point(Math.cos(t * 3), Math.sin(t * 3)) : null) },
];

function run(c: (typeof cases)[number]): string {
  const town = newOdinTown(5),
    camp = town.world.camp();
  town.place(Structure.Camp, camp, 0);
  for (const b of town.placed) b.progress = 1;
  ++town.changes;
  town.reveal(camp.x, camp.y, 40);
  const odin = odinOf(town)!;
  // Open ground with a stand of trees round it, so that the band has work at hand.
  let best = point(camp.x + 4, camp.y + 4),
    most = -1;
  for (let y = Math.floor(camp.y) - 25; y <= camp.y + 25; ++y)
    for (let x = Math.floor(camp.x) - 25; x <= camp.x + 25; ++x) {
      const at = point(x + 0.5, y + 0.5);
      if (!town.grid.walkable(at) || wildTrees(town.world, x, y) > 0) continue;
      let trees = 0,
        open = 0;
      for (let dy = -3; dy <= 3; ++dy)
        for (let dx = -3; dx <= 3; ++dx) {
          if (wildTrees(town.world, x + dx, y + dy) > 0) ++trees;
          else if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && town.grid.walkable(point(at.x + dx, at.y + dy))) ++open;
        }
      const score = open === 9 ? Math.min(trees, 14) * 100 - distance(at, camp) : -1;
      if (score > most) (most = score), (best = at);
    }
  odin.position = best;
  const kinds: UnitType[] = ['warrior', 'worker', 'archer', 'worker'];
  for (let i = 0; i < 12; ++i) {
    const angle = i * 2.399963,
      r = 0.8 + 0.4 * Math.sqrt(i);
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + Math.cos(angle) * r, odin.position.y + Math.sin(angle) * r)), kinds[i % 4]);
  }
  setShare(town, 1);
  // The first input, then the band settles and takes up the work at hand.
  steerOdin(town, point(1, 0));
  town.advance(dt);
  steerOdin(town, point(), false);
  for (let i = 0; i < 480; ++i) town.advance(dt);
  const ground = town.band.formedAt ?? odin.position;
  if (c.before) {
    odin.position = town.grid.nearestWalkable(c.before(odin.position, ground));
    for (let i = 0; i < 60; ++i) town.advance(dt);
  }
  const members = town.folk.filter((p) => town.band.has(p.id));
  const doing = new Map<string, number>();
  for (const p of members) doing.set(Activity[p.activity], (doing.get(Activity[p.activity]) ?? 0) + 1);
  const left = new Map<number, number>();
  for (let i = 0; i < c.seconds * 60; ++i) {
    const t = i * dt,
      way = c.way(t, odin.position, ground);
    steerOdin(town, way ?? point(), !!way);
    town.advance(dt);
    for (const p of members)
      if (!left.has(p.id) && (town.band.called.includes(p.id) || (town.band.streaming && p.ordered && p.task === Activity.Moving))) left.set(p.id, t + dt);
  }
  const times = [...left.values()];
  return `${c.name.padEnd(19)} ${String(left.size).padStart(2)} of ${members.length} left their work${times.length ? `, the first at ${Math.min(...times).toFixed(2)} s, the last at ${Math.max(...times).toFixed(2)} s` : ''} (doing before: ${[...doing].map(([k, v]) => `${v} ${k}`).join(', ')})`;
}
for (const c of cases) console.log(run(c));
