// What the stream's groups cost as they set out, and what Odin's side's knowing of creatures costs, measured apart
// from any fight so that two trees can be compared exactly (the same town, the same groups, no ticks between them).
//   node studies/defence/run.mjs muster-cost [--tree=/path/to/other/checkout]
// 1. Sixty groups of eight of the stream, each mustered at its mouth on a fresh copy of the same staged settlement:
//    the A* searches and the milliseconds the muster took, for the groups that march on the World Tree's shore and
//    for the others. 2. The creature buckets of `nearby-units.ts` filled again for 400 creatures, as each tick does.
import { performance } from 'node:perf_hooks';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Building } from '../../packages/engine/src/town-models';
import { Structure } from '../../packages/engine/src/building-catalog';
import { add, point } from '../../packages/engine/src/geometry';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { gateOrder } from '../../packages/engine/src/gate-progression';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { searchStats } from '../../packages/engine/src/walk-paths';
import { creaturesNear, unitsMoved } from '../../packages/engine/src/nearby-units';
import { raidAim } from '../../packages/engine/src/monster-navigation';
import type { Monster } from '../../packages/engine/src/person';

setInvasionDials({ stream: false });
const town = newOdinTown(5),
  camp = town.world.camp(),
  at = (dx: number, dy: number) => town.grid.nearestWalkable(add(camp, point(dx, dy)));
const raise = (kind: Structure, where: ReturnType<typeof at>) => {
  const b = new Building(town.nextId++, kind, where, 0, 0);
  b.village = 0;
  b.progress = 1;
  town.placed.push(b);
};
town.nextId = Math.max(town.nextId, 1);
raise(Structure.Camp, at(3, 0));
town.foundSettlement(0);
for (const [dx, dy] of [[6, 4], [-4, 4], [7, -3], [-3, -4]]) raise(Structure.Tent, at(dx, dy));
++town.changes;
for (let i = 0; i < 40; ++i) makeSprout(town, TreeSpecies.GreenFir, at(Math.cos(i * 2.4) * (2 + 0.45 * Math.sqrt(i)), Math.sin(i * 2.4) * (2 + 0.45 * Math.sqrt(i))), 'worker');
town.tick(0);
const gate = gateOrder(town)[0],
  site = town.world.dungeons()[gate] as { discovered?: boolean } | undefined;
if (site) site.discovered = true;
if ((town as unknown as { open?: number[] }).open) (town as unknown as { open: number[] }).open[gate] = 1;
const mix = [MonsterRank.Swarmer, MonsterRank.Grunt, MonsterRank.Swarmer, MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Grunt, MonsterRank.Spitter, MonsterRank.Swarmer];
const tally = { shore: { groups: 0, searches: 0, ms: 0 }, other: { groups: 0, searches: 0, ms: 0 } };
// Warm the code paths once, so the first group does not pay for the JIT.
for (let g = 0; g < 2; ++g) sendRanks(town as never, gate, mix);
town.beasts = [];
for (let g = 0; g < 60; ++g) {
  town.raidCount = g;
  const searched = searchStats.searches, from = performance.now(),
    sent = sendRanks(town as never, gate, mix) as Monster[],
    ms = performance.now() - from,
    aim = sent[0] ? (raidAim as ((m: Monster) => object | undefined) | undefined)?.(sent[0]) : undefined,
    kind = aim && 'shore' in aim ? tally.shore : tally.other;
  ++kind.groups;
  kind.searches += searchStats.searches - searched;
  kind.ms += ms;
  town.beasts = [];
}
for (const [name, k] of Object.entries(tally))
  console.log(`groups ${name === 'shore' ? 'marching on the shore' : 'going for Odin\'s own'}: ${k.groups}, ${(k.searches / Math.max(1, k.groups)).toFixed(1)} searches and ${(k.ms / Math.max(1, k.groups)).toFixed(2)} ms a group to set out`);
// 400 creatures round the camp and out in the land beyond, the buckets filled again 2000 times.
for (let i = 0; i < 50; ++i) {
  const sent = sendRanks(town as never, gate, mix) as Monster[];
  sent.forEach((m, k) => (m.position = i % 2 ? at(Math.cos(i + k) * 8, Math.sin(i + k) * 8) : { ...m.position }));
}
const reps = 2000, from = performance.now();
let seen = 0;
for (let r = 0; r < reps; ++r) {
  unitsMoved(town);
  seen += creaturesNear(town, camp, 1).length;
}
console.log(`creature buckets for ${town.beasts.length} creatures: ${(((performance.now() - from) / reps) * 1000).toFixed(1)} µs a fill (${seen > 0 ? 'found some' : 'none near'})`);
