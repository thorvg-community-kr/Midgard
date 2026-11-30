// The cost of the largest fight: one engine tick with 160 tree children against 80, 160 and 240 raiders of the stream,
// by part. Not a test: it prints what this machine takes.
//   node studies/defence/run.mjs crowd-cost [raiders ...] [--seconds=N]
//   node studies/defence/run.mjs crowd-cost --tree=/home/soon/.cache/midgard-refactor/int    (the game before)
// Staged as the game reaches it: Odin's settlement on the founding shore (a camp, tents and a campfire) with 160
// tree children of every kind, the band at half, and raiders of the stream sent by groups of eight from where the
// stream comes out (the land beyond an entry, or the first cave before the change) until the count stands afield.
// Raiders cannot be felled and tree children and Odin are kept on their feet, so the fight lasts the measurement.
import { performance } from 'node:perf_hooks';
import { Town } from '../../packages/engine/src/town';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { add, point, rotated } from '../../packages/engine/src/geometry';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { setShare } from '../../packages/engine/src/odin-band';
import { gateOrder } from '../../packages/engine/src/gate-progression';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { tickProbe } from '../../packages/engine/src/town-tick';
import { searchStats, WalkGrid } from '../../packages/engine/src/walk-paths';
import { Activity } from '../../packages/engine/src/person';
import type { UnitType } from '../../packages/engine/src/unit-types';
import { setExperiments } from '../../packages/engine/src/experiments';
import { stakeWall, tileCentre } from '../../packages/engine/src/wall-stroke';
import { neckWall } from '../walls/neck-wall';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  counts = args.filter((a) => /^\d+$/.test(a)).map(Number),
  seconds = Number(flag('seconds') ?? 60),
  arrival = Number(flag('arrival') ?? 20),
  seed = Number(flag('seed') ?? 5),
  // With --wall the field is walled across a few tiles inside the way in (the `walls` experiment), and every five
  // seconds a tile of it falls and stands again, as raiders tear it down and builders raise it.
  walled = args.includes('--wall'),
  people = 160,
  dt = 1 / 60,
  kinds: UnitType[] = ['warrior', 'warrior', 'archer', 'worker', 'breaker', 'mage', 'worker', 'archer'],
  mix = [MonsterRank.Swarmer, MonsterRank.Grunt, MonsterRank.Swarmer, MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Grunt, MonsterRank.Spitter, MonsterRank.Swarmer];

function stage(): Town {
  setInvasionDials({ stream: false });
  const town = newOdinTown(seed),
    camp = town.world.camp(),
    at = (dx: number, dy: number) => town.grid.nearestWalkable(add(camp, point(dx, dy)));
  town.told.push('perk:set:homes', 'perk:type:warrior', 'perk:type:archer', 'perk:type:mage', 'perk:type:breaker');
  const raise = (kind: Structure, where: ReturnType<typeof at>) => {
    const b = new Building(town.nextId++, kind, where, 0, 0);
    b.village = 0;
    b.progress = 1;
    town.placed.push(b);
    return b;
  };
  town.nextId = Math.max(town.nextId, 1);
  raise(Structure.Camp, at(3, 0));
  town.foundSettlement(0);
  raise(Structure.Campfire, at(0, 3));
  for (const [dx, dy] of [[6, 4], [-4, 4], [7, -3], [-3, -4]]) raise(Structure.Tent, at(dx, dy));
  ++town.changes;
  Object.assign(town.stock(0), new Resources(400, 200, 200, 200, 0, 200, 50, 50));
  for (let i = 0; i < people; ++i) {
    const spread = 2 + 0.45 * Math.sqrt(i);
    makeSprout(town, TreeSpecies.GreenFir, at(Math.cos(i * 2.4) * spread, Math.sin(i * 2.4) * spread), kinds[i % kinds.length]);
  }
  setShare(town, 0.5);
  if (walled) {
    setExperiments({ walls: true });
    town.told.push('perk:set:defence');
    const plan = neckWall(town, 0);
    stakeWall(town, plan.tiles.map(tileCentre));
    town.completeConstruction();
  }
  town.tick(0);
  return town;
}
interface Phase { creatureSearches: number; name: string; times: number[]; worst: Map<string, number>; worstAt: number; parts: Map<string, number>; searches: number; expanded: number; seconds: number }
function run(raiders: number): Phase[] {
  const town = stage(),
    odin = odinOf(town)!,
    gate = gateOrder(town)[0],
    proto = Town.prototype as unknown as Record<string, (...a: unknown[]) => unknown>,
    grids = WalkGrid.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  const phases: Phase[] = [
    { creatureSearches: 0, name: `coming in (first ${arrival} s)`, times: [], worst: new Map(), worstAt: 0, parts: new Map(), searches: 0, expanded: 0, seconds: arrival },
    { creatureSearches: 0, name: `held (next ${seconds} s)`, times: [], worst: new Map(), worstAt: 0, parts: new Map(), searches: 0, expanded: 0, seconds },
  ];
  let phase = phases[0];
  // Before the change the stream came out of the first cave: it must be open to send.
  const site = town.world.dungeons()[gate] as { discovered?: boolean } | undefined;
  if (site) site.discovered = true;
  if ((town as unknown as { open?: number[] }).open) (town as unknown as { open: number[] }).open[gate] = 1;
  const one = new Map<string, number>();
  const add = (label: string, ms: number) => {
    phase.parts.set(label, (phase.parts.get(label) ?? 0) + ms);
    one.set(label, (one.get(label) ?? 0) + ms);
  };
  const timed = (owner: Record<string, (...a: unknown[]) => unknown>, method: string, label: string) => {
    const inner = owner[method];
    let depth = 0;
    owner[method] = function (this: unknown, ...a: unknown[]) {
      if (depth) return inner.apply(this, a);
      ++depth;
      const from = performance.now();
      try {
        return inner.apply(this, a);
      } finally {
        --depth;
        add(label, performance.now() - from);
      }
    };
    return () => (owner[method] = inner);
  };
  // The slowest searches of the run: who asked (a creature on the open ground or Odin's side), from where to where.
  const slow: { ms: number; cells: number; who: string; from: string; to: string }[] = [];
  const pathOf = grids.path,
    stirOf = proto.stir;
  // Searches made while the creatures move, or while a group is mustered, are the creatures'.
  let creatures = 0;
  proto.stir = function (this: unknown, ...a: unknown[]) {
    ++creatures;
    try {
      return stirOf.apply(this, a);
    } finally {
      --creatures;
    }
  };
  grids.path = function (this: WalkGrid, ...a: unknown[]) {
    const from = performance.now(), cells = searchStats.expanded, searched = searchStats.searches, out = pathOf.apply(this, a) as unknown[];
    const took = performance.now() - from, f = a[0] as { x: number; y: number }, t = a[1] as { x: number; y: number };
    const creature = creatures > 0;
    if (creature) phase.creatureSearches += searchStats.searches - searched;
    slow.push({ ms: took, cells: searchStats.expanded - cells, who: creature ? 'creature' : "Odin's side", from: `${f.x.toFixed(0)},${f.y.toFixed(0)}`, to: `${t.x.toFixed(0)},${t.y.toFixed(0)}${out.length ? '' : ' (none)'}` });
    if (slow.length > 64) slow.sort((x, y) => y.ms - x.ms).length = 8;
    return out;
  };
  const undo = [
    () => (grids.path = pathOf),
    () => (proto.stir = stirOf),
    timed(proto, 'stir', 'in: stir (monsters)'),
    timed(proto, 'fight', 'in: fight (people)'),
    timed(grids, 'path', 'in: path searches'),
    timed(grids, 'rebuild', 'in: ground rebuilds'),
    timed(grids, 'clear', 'in: line checks'),
    timed(grids, 'sharesLand', 'in: sharesLand'),
  ];
  let lapName = '', lapAt = 0;
  tickProbe.lap = (part) => {
    const now = performance.now();
    if (lapName) add(lapName, now - lapAt);
    lapAt = now;
    lapName = part === 'start' ? 'lap: monsters and upkeep' : part === 'monsters and upkeep' ? 'lap: band' : part === 'band' ? 'lap: people' : part === 'people' ? 'lap: separate people' : part === 'separate people' ? 'lap: pack' : 'lap: end';
  };
  const warm = Math.round(arrival / dt),
    steps = warm + Math.round(seconds / dt);
  let group = 0, down: { x: number; y: number } | null = null;
  const searchesFrom = [0, 0];
  for (let i = 0; i < steps; ++i) {
    if (i === 0 || i === warm) {
      if (i === warm) {
        phase.searches = searchStats.searches - searchesFrom[0];
        phase.expanded = searchStats.expanded - searchesFrom[1];
        phase = phases[1];
      }
      searchesFrom[0] = searchStats.searches;
      searchesFrom[1] = searchStats.expanded;
    }
    // Groups of eight come out of the stream's mouth every quarter second until the count stands afield.
    const afield = town.beasts.filter((m) => m.raider && m.health > 0).length;
    if (i % 15 === 0 && afield < raiders) {
      ++creatures;
      const sent = sendRanks(town as never, gate, Array.from({ length: Math.min(8, raiders - afield) }, (_, k) => mix[(group + k) % mix.length]));
      --creatures;
      ++group;
      // Each group is drawn its own aim by its number, as `sendPack` numbers them.
      ++town.raidCount;
      for (const m of sent) m.health = m.vigor = 1e6;
    }
    for (const p of town.folk) {
      if (p.health < 0.5) p.health = 1;
      p.downedAt = -1;
    }
    odin.health = 1;
    if (walled && i % 300 === 150) {
      const walls = town.placed.filter((b) => b.kind === Structure.Wall), fallen = walls[(i / 300) % Math.max(1, walls.length) | 0];
      if (fallen) {
        down = { ...fallen.center };
        town.raze(fallen.id);
      }
    } else if (walled && i % 300 === 0 && down) {
      stakeWall(town, [down]);
      town.completeConstruction();
      down = null;
    }
    one.clear();
    const from = performance.now();
    town.advance(dt);
    const took = performance.now() - from;
    phase.times.push(took);
    if (lapName) add(lapName, performance.now() - lapAt);
    lapName = '';
    if (took > phase.worstAt) [phase.worstAt, phase.worst] = [took, new Map(one)];
  }
  phase.searches = searchStats.searches - searchesFrom[0];
  phase.expanded = searchStats.expanded - searchesFrom[1];
  tickProbe.lap = null;
  for (const u of undo.reverse()) u();
  const camp = town.world.camp();
  slow.sort((x, y) => y.ms - x.ms);
  for (const q of slow.slice(0, 5)) console.log(`    slow search ${q.ms.toFixed(2)} ms, ${q.cells} cells, ${q.who} ${q.from} -> ${q.to}`);
  console.log(
    `160 tree children against ${raiders} raiders: at the end ${town.beasts.filter((m) => m.health > 0 && Math.hypot(m.position.x - camp.x, m.position.y - camp.y) < 14).length} raiders within 14 tiles of the camp, ` +
      `${town.folk.filter((p) => p.activity === Activity.Fighting).length} of Odin's side fighting`,
  );
  return phases;
}
const ms = (v: number) => v.toFixed(2).padStart(6);
for (const raiders of counts.length ? counts : [80, 160, 240])
  for (const r of run(raiders)) {
    const times = [...r.times].sort((a, b) => a - b),
      at = (q: number) => times[Math.min(times.length - 1, Math.floor(times.length * q))];
    console.log(
      `  ${r.name.padEnd(22)} | tick median ${ms(at(0.5))} ms, p95 ${ms(at(0.95))}, worst ${ms(times[times.length - 1])}` +
        ` | ${(r.searches / r.seconds).toFixed(1)} searches/s (${(r.creatureSearches / r.seconds).toFixed(1)} by creatures), ${(r.expanded / Math.max(1, r.searches)).toFixed(0)} cells a search`,
    );
    for (const [part, total] of [...r.parts].sort((a, b) => a[0].localeCompare(b[0])))
      console.log(`      ${part.padEnd(26)} ${ms(total / r.times.length)} ms a tick | in the worst tick ${ms(r.worst.get(part) ?? 0)}`);
  }
