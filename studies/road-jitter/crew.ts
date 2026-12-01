// Who shakes left and right in a road crew. A tent on the founding shore of seed 5, N workers, a road of `tiles`
// staked from the tent across open ground and through a few trees. Records every tick (60 a second) each worker's
// position, activity and the side of the screen it works toward, and counts per worker:
//   flips/s   the side of its work strokes' aims (left or right of it on screen) changing from one stroke to the next
//   reversals the screen-x step changing sign between moves of more than a hundredth of a tile while at the road
//   lateral   screen pixels walked back and forth (the sum of |dx| less the net) while at the road
//   node studies/road-jitter/run.mjs crew [workers] [tiles] [--dump=FILE]
import { writeFileSync } from 'node:fs';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { add, point } from '../../packages/engine/src/geometry';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { activeWorkStroke } from '../../packages/engine/src/work-stroke';
import { Activity } from '../../packages/engine/src/person';
import { wildTrees } from '../../packages/engine/src/world-map';

const args = process.argv.slice(2),
  nums = args.filter((a) => /^\d+$/.test(a)).map(Number),
  workers = nums[0] ?? 5,
  tiles = nums[1] ?? 14,
  dumpTo = args.find((a) => a.startsWith('--dump='))?.split('=')[1],
  dt = 1 / 60,
  sx = (p: { x: number; y: number }) => (p.x - p.y) * 16;

setInvasionDials({ stream: false });
const town = newOdinTown(5),
  camp = town.world.camp(),
  odin = odinOf(town)!;
town.beasts = [];
town.told.push('perk:set:campfire', 'perk:set:roads');
const tentAt = town.grid.nearestWalkable(add(camp, point(0, 0)));
const tent = new Building(town.nextId++, Structure.Tent, tentAt, 0, 0);
tent.village = 0;
tent.progress = 1;
town.placed.push(tent);
++town.changes;
Object.assign(town.stock(0), new Resources(400, 200, 200, 200, 0, 200, 50, 50));
// The direction across the most open ground with a few trees: try eight headings, take the one whose way stays walkable
// and crosses 2 to 6 tree tiles.
const door = tent.door();
let best: { dx: number; dy: number; trees: number } | null = null;
for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
  const len = Math.hypot(dx, dy);
  let ok = true, trees = 0;
  for (let s = 1; s <= tiles; ++s) {
    const at = add(door, point((dx / len) * s, (dy / len) * s));
    const x = Math.floor(at.x), y = Math.floor(at.y);
    if (!town.inPlay?.(at) && !town.world.walkable?.(x, y) && !town.grid.walkable(at)) ok = false;
    if (wildTrees(town.world, x, y) > 0) ++trees;
  }
  if (ok && (!best || Math.abs(trees - 4) < Math.abs(best.trees - 4))) best = { dx: dx / len, dy: dy / len, trees };
}
const dirArg = args.find((a) => a.startsWith('--dir='))?.split('=')[1]?.split(',').map(Number);
const head = dirArg ? { dx: dirArg[0] / Math.hypot(dirArg[0], dirArg[1]), dy: dirArg[1] / Math.hypot(dirArg[0], dirArg[1]), trees: -1 } : best ?? { dx: 1, dy: 0, trees: 0 };
odin.position = town.grid.nearestWalkable(add(door, point(-head.dx * 2, -head.dy * 2)));
for (let i = 0; i < workers; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(add(door, point(Math.cos(i) * 1.5, Math.sin(i) * 1.5))), 'worker');
town.tick(0);
const end = add(door, point(head.dx * tiles, head.dy * tiles));
const built = town.buildRoad([sharpAnchor(add(door, point(head.dx * 0.6, head.dy * 0.6))), sharpAnchor(end)]);
if (!built) throw Error('road refused: ' + town.canBuildRoad([sharpAnchor(door), sharpAnchor(end)]).reason);
const road = town.roads().roads().at(-1)!;
console.log(`road of ${tiles} tiles toward (${head.dx.toFixed(2)}, ${head.dy.toFixed(2)}) through ${head.trees} tree tiles, ${workers} workers`);
const crew = town.folk.filter((p) => p !== odin);
type Row = { t: number; id: number; x: number; y: number; act: string; side: number; stroke: number };
const rows: Row[] = [];
const face = new Map(crew.map((p) => [p.id, { side: 1, flips: 0, walkFlips: 0, lastFlip: -1, quick: 0 }]));
const stat = new Map<number, { flips: number; strokes: number; lastSide: number; lastStroke: number; reversals: number; lastDx: number; absDx: number; net: number; roadTicks: number }>();
for (const p of crew) stat.set(p.id, { flips: 0, strokes: 0, lastSide: 0, lastStroke: -1, reversals: 0, lastDx: 0, absDx: 0, net: 0, roadTicks: 0 });
const stuck = new Map<number, { at: { x: number; y: number }; since: number; told: boolean }>();
const last = new Map(crew.map((p) => [p.id, { ...p.position }]));
let t = 0;
for (; t < 600 && road.built < 1; t += dt) {
  town.advance(dt);
  for (const p of crew) {
    const s = stat.get(p.id)!, before = last.get(p.id)!, w = activeWorkStroke(p, town.time);
    const atRoad = p.activity === Activity.Roadwork;
    let side = 0;
    if (w) {
      const off = sx(w.aim) - sx(p.position);
      side = Math.abs(off) > 2 ? Math.sign(off) : 0;
      if (w.start !== s.lastStroke) {
        s.lastStroke = w.start;
        if (atRoad || w.activity === Activity.Roadwork) {
          ++s.strokes;
          if (side && s.lastSide && side !== s.lastSide) ++s.flips;
          if (side) s.lastSide = side;
        }
      }
    }
    const dx = sx(p.position) - sx(before);
    if (atRoad) {
      ++s.roadTicks;
      s.absDx += Math.abs(dx);
      s.net += dx;
      if (Math.abs(dx) > 0.16) {
        if (s.lastDx && Math.sign(dx) !== Math.sign(s.lastDx)) ++s.reversals;
        s.lastDx = dx;
      }
    }
    // The renderer's rule (world-sprouts.ts): walking faces the displayed step once it passes .55 of a frame's 0.04 s
    // pixel; a stroke faces its aim beyond 2 px; otherwise the side is kept.
    const f = face.get(p.id)!, was = f.side;
    if (w) { const off = sx(w.aim) - sx(p.position); if (Math.abs(off) > 2) f.side = off < 0 ? -1 : 1; }
    else if (Math.abs(dx) > dt * 0.55) f.side = dx < 0 ? -1 : 1;
    if (f.side !== was && (atRoad || p.task === Activity.Roadwork)) { ++f.flips; if (!w) ++f.walkFlips; if (t - f.lastFlip < 0.5) ++f.quick; f.lastFlip = t; }
    if (process.env.PROBE && p.id === Number(process.env.PROBE) && Math.abs(t - Number(process.env.AT ?? 50)) < 0.02) {
      for (const o of town.folk) if (o !== p && Math.hypot(o.position.x - p.position.x, o.position.y - p.position.y) < 0.8) console.log('   near', o.id === odin.id ? 'Odin' : o.id, o.position, JSON.stringify(o.path.at(-1)), Activity[o.activity], o.tree);
      console.log('probe', p.tree, t.toFixed(3), p.position, JSON.stringify(p.path), Activity[p.activity], Activity[p.task], p.target, p.supplyTarget, p.supplyRoad, town.walkingSpeed(p));
    }
    if (process.env.ORBIT) {
      const k = stuck.get(p.id);
      if (!k || !p.moving() || Math.hypot(p.position.x - k.at.x, p.position.y - k.at.y) > 0.05) stuck.set(p.id, { at: { ...p.position }, since: t, told: false });
      else if (!k.told && t - k.since > 2) {
        k.told = true;
        const goal = p.path.at(-1)!;
        console.log(`orbit #${p.id} t=${t.toFixed(2)} at ${p.position.x.toFixed(3)},${p.position.y.toFixed(3)} path ${JSON.stringify(p.path.map((q) => [+q.x.toFixed(3), +q.y.toFixed(3)]))} ${Activity[p.activity]}/${Activity[p.task]} target ${p.target} tree ${p.tree}`);
        for (const o of town.folk) if (o !== p && Math.hypot(o.position.x - goal.x, o.position.y - goal.y) < 0.6)
          console.log(`   near: ${o.id === odin.id ? 'Odin' : '#' + o.id} at ${o.position.x.toFixed(3)},${o.position.y.toFixed(3)} ${Activity[o.activity]} moving ${o.moving()} path-end ${JSON.stringify(o.path.at(-1))}`);
      }
    }
    rows.push({ t: +t.toFixed(4), id: p.id, x: +p.position.x.toFixed(4), y: +p.position.y.toFixed(4), act: Activity[p.activity], side, stroke: w ? w.start : -1 });
    last.set(p.id, { ...p.position });
  }
}
console.log(`built ${road.built.toFixed(2)} in ${t.toFixed(1)} s`);
let total = { flips: 0, reversals: 0, lateral: 0, seconds: 0 };
for (const [id, s] of stat) {
  const secs = s.roadTicks * dt, lateral = s.absDx - Math.abs(s.net);
  total.flips += s.flips; total.reversals += s.reversals; total.lateral += lateral; total.seconds += secs;
  console.log(`  #${id}: ${secs.toFixed(1)} s at the road, ${s.strokes} strokes, ${s.flips} side flips (${(s.flips / Math.max(1, secs)).toFixed(2)}/s), ${s.reversals} reversals (${(s.reversals / Math.max(1, secs)).toFixed(2)}/s), lateral ${lateral.toFixed(0)} px`);
}
for (const [id, f] of face) console.log(`  #${id} facing: ${f.flips} flips (${f.walkFlips} by a step), ${f.quick} within half a second of the last`);
const facings = [...face.values()], worst = Math.max(...facings.map((f) => f.quick));
console.log(`total: facing flips ${(facings.reduce((a, f) => a + f.flips, 0) / t).toFixed(2)}/s over the crew (${facings.reduce((a, f) => a + f.quick, 0)} within half a second of the last, worst worker ${worst}), aim-side flips ${(total.flips / total.seconds).toFixed(3)}/s, reversals ${(total.reversals / total.seconds).toFixed(3)}/s, lateral ${(total.lateral / total.seconds).toFixed(1)} px/s`);
if (dumpTo) writeFileSync(dumpTo, JSON.stringify(rows));
