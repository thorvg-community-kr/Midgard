// Measures what carrying costs and brings, in real games: wood and stone a minute into the stores with workers at the
// base, the time a tent takes, how often followers' loads reach Odin, and the tick by part and path searches a second
// with a large base. Not a test. `node studies/pack/run.mjs [stores|tent|band|cost|all] [--seeds=5,11,42] [--baseline=<tree>]`
import { performance } from 'node:perf_hooks';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Activity, Race } from '../../packages/engine/src/person';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { setShare } from '../../packages/engine/src/odin-band';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { setInvasionDials } from '../../packages/engine/src/raid-progression';
import { searchStats } from '../../packages/engine/src/walk-paths';
import { tickProbe } from '../../packages/engine/src/town-tick';
import { packTotal } from '../../packages/engine/src/carried-resources';
import { Resources } from '../../packages/engine/src/building-catalog';
import type { Town } from '../../packages/engine/src/town';

const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  scene = args.find((a) => !a.startsWith('--')) ?? 'all',
  seeds = (flag('seeds') ?? '5,11,42').split(',').map(Number);

const ring = (c: Point, i: number, gap: number) =>
  point(c.x + Math.cos(i * 2.4) * (gap + 0.45 * Math.sqrt(i)), c.y + Math.sin(i * 2.4) * (gap + 0.45 * Math.sqrt(i)));
/** A founded camp with `count` workers round it, the stream of raids off, Odin held still by the player. */
function base(seed: number, count: number): Town {
  setInvasionDials({ stream: false });
  const town = newOdinTown(seed);
  town.place(Structure.Camp, town.world.camp(), 0);
  const camp = town.placed.at(-1)!;
  camp.progress = 1;
  town.unfounded = false;
  ++town.changes;
  const stock = town.stock(camp.village);
  stock.wood = stock.stone = 0;
  for (let i = 0; i < count; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(ring(camp.center, i, 1.5)));
  setShare(town, 0);
  return town;
}
/** Counts what goes into the stores by kind. */
function countStores(town: Town): Resources {
  const into = new Resources(),
    store = town.store.bind(town);
  town.store = (gain: Resources, village: number) => {
    into.add(gain);
    store(gain, village);
  };
  return into;
}

/** Units a tree child walked, summed over everyone: the trips' cost on the ground. */
function walkMeter(town: Town) {
  const last = new Map<number, Point>();
  let walked = 0;
  return {
    step() {
      for (const p of town.folk) {
        if (p.race !== Race.TreeBorn) continue;
        const was = last.get(p.id);
        if (was) walked += Math.hypot(p.position.x - was.x, p.position.y - was.y);
        last.set(p.id, { ...p.position });
      }
    },
    get walked() {
      return walked;
    },
  };
}
/** What Odin holds of resources: before the one pool it was his own pack, after it there is none. */
const odinHolds = (town: Town): number => {
  const odin = odinOf(town);
  return odin ? odin.carrying + packTotal(odin) : 0;
};
/**
 * Workers at the base, Odin held by the player `off` tiles from the camp (0: at it). Resources a minute into the pool
 * (the stores and, before the one pool, Odin's pack), trips (a tree child's one handed over) and tiles walked a minute.
 */
function stores(seed: number, count: number, minutes = 5, off = 0) {
  const town = base(seed, count),
    into = countStores(town),
    village = town.placed[0].village,
    meter = walkMeter(town),
    odin = odinOf(town)!;
  if (off) {
    odin.position = town.grid.nearestWalkable(point(odin.position.x + off, odin.position.y + off * 0.4));
    odin.path = [];
  }
  let odinGot = 0,
    throughOdin = 0,
    seen = 0,
    trips = 0,
    held = odinHolds(town);
  const hands = new Map<number, number>();
  for (let t = 0; t < minutes * 600; ++t) {
    noteOdinInput(town);
    town.advance(0.1);
    meter.step();
    const now = odinHolds(town);
    if (now > held) odinGot += now - held;
    held = now;
    // After the one pool, what Odin takes in goes into the stores without passing `store`: counted from its moves.
    const moves = (town.behaviour as unknown as { poolMoves?: { serial: number; kind: string; count: number }[] }).poolMoves ?? [];
    for (const move of moves) if (move.serial >= seen && move.kind === 'into') throughOdin += move.count;
    if (moves.length) seen = moves[moves.length - 1].serial + 1;
    for (const p of town.folk) {
      if (p.race !== Race.TreeBorn) continue;
      const was = hands.get(p.id) ?? 0;
      if (p.carrying < was && p.activity !== Activity.Fighting) trips += was - p.carrying;
      hands.set(p.id, p.carrying);
    }
    // Room in the stores all along, so that the rate is what the carrying brings.
    if (t % 10 === 0) town.stock(village).wood = town.stock(village).stone = 0;
  }
  const carried = town.folk.reduce((sum, p) => (p === odin ? sum : sum + p.carrying + packTotal(p)), 0);
  console.log(
    `stores seed ${seed} ${String(count).padStart(3)} workers, Odin ${off ? off + ' tiles off' : 'at the camp'}: into the pool ${((into.wood + into.stone + into.bones + odinGot + throughOdin) / minutes).toFixed(1).padStart(6)}/min ` +
      `(put in at a store ${((into.wood + into.stone + into.bones) / minutes).toFixed(1)}, into Odin's own pack ${(odinGot / minutes).toFixed(1)}, into the stores through Odin ${(throughOdin / minutes).toFixed(1)}), ` +
      `ones handed over ${(trips / minutes).toFixed(1)}/min, walked ${(meter.walked / minutes).toFixed(0)} tiles/min (carried at the end ${carried})`,
  );
}

/** A watchtower staked far from the seat with Odin standing beside it, the stores holding what it needs. */
function farSite(seed: number, count: number) {
  const town = base(seed, count),
    odin = odinOf(town)!,
    camp = town.placed[0],
    stock = town.stock(camp.village),
    meter = walkMeter(town);
  town.told.push('perk:set:defences');
  stock.wood = 40;
  stock.stone = 20;
  let staked = false;
  for (let r = 16; r < 26 && !staked; ++r)
    for (let k = 0; k < 16 && !staked; ++k) {
      const at = town.grid.nearestWalkable(point(camp.center.x + r * Math.cos(k / 2.5), camp.center.y + r * Math.sin(k / 2.5)));
      // A building is staked where Odin is.
      odin.position = town.grid.nearestWalkable(point(at.x + 2, at.y + 2));
      town.reveal(at.x, at.y, 8);
      staked = town.place(Structure.Watchtower, at, 0);
    }
  if (!staked) throw new Error('no room for the far tower');
  const site = town.placed.at(-1)!;
  odin.position = town.grid.nearestWalkable(point(site.center.x + 1.8, site.center.y + 1.8));
  odin.path = [];
  let done = -1;
  for (let t = 0; t < 15 * 600 && done < 0; ++t) {
    noteOdinInput(town);
    town.advance(0.1);
    meter.step();
    if (site.built()) done = t / 10;
  }
  console.log(
    `far   seed ${seed} ${String(count).padStart(3)} workers, watchtower ${distance(site.center, camp.center).toFixed(0)} tiles from the seat, Odin beside it: ` +
      `built in ${done < 0 ? 'over 900' : done.toFixed(1)} s, walked ${meter.walked.toFixed(0)} tiles`,
  );
}

function tent(seed: number, count: number, kind = Structure.Tent) {
  const town = base(seed, count);
  town.told.push('perk:set:homes', 'perk:set:defences');
  const camp = town.placed[0];
  let staked = false;
  for (let r = 4; r < 9 && !staked; ++r)
    for (let k = 0; k < 12 && !staked; ++k)
      staked = town.place(kind, town.grid.nearestWalkable(point(camp.center.x + r * Math.cos(k / 2), camp.center.y + r * Math.sin(k / 2))), 0);
  if (!staked) throw new Error('no room for the tent');
  const site = town.placed.at(-1)!;
  let done = -1;
  for (let t = 0; t < 10 * 600 && done < 0; ++t) {
    noteOdinInput(town);
    town.advance(0.1);
    if (site.built()) done = t / 10;
  }
  console.log(`${Structure[kind].toLowerCase().padEnd(10)} seed ${seed} ${String(count).padStart(3)} workers, empty stores: built in ${done < 0 ? 'over 600' : done.toFixed(1)} s`);
}

/**
 * Followers on the band's ground round a still Odin: how often a follower's one reaches him (a follower that held some
 * holds none the next tick, on its feet and not fighting), when his pack is full, and what lies on the ground.
 */
function band(seed: number, count: number, minutes = 3) {
  const town = base(seed, count),
    odin = odinOf(town)!;
  setShare(town, 1);
  const start = { ...odin.position },
    held = new Map<number, number>();
  let given = 0,
    givenWhileRoom = 0,
    full = -1;
  for (let t = 0; t < minutes * 600; ++t) {
    // A walk off the camp, then the player lets go: the band settles round him and forages.
    if (t === 0) town.walkTo(odin, town.grid.nearestWalkable(point(start.x + 6, start.y + 4)));
    if (t < 50) noteOdinInput(town);
    town.advance(0.1);
    for (const p of town.folk) {
      if (p === odin) continue;
      const now = p.carrying + packTotal(p),
        was = held.get(p.id) ?? 0;
      if (now < was && p.activity !== Activity.Fighting) given += was - now;
      held.set(p.id, now);
    }
    if (full < 0 && packTotal(odin) >= 60) {
      full = t / 10;
      givenWhileRoom = given;
    }
  }
  const kept = town.folk.reduce((sum, p) => (p === odin ? sum : sum + p.carrying + packTotal(p)), 0);
  console.log(
    `band  seed ${seed} ${String(count).padStart(3)} followers: ones given to Odin ${(given / minutes).toFixed(1)}/min, Odin's pack ${packTotal(odin)}` +
      `${full >= 0 ? ` (full at ${full.toFixed(0)} s, ${givenWhileRoom} of it the followers' ones, ${((givenWhileRoom / full) * 60).toFixed(1)}/min while it had room)` : ''}, kept by followers at the end ${kept}, on the ground ${town.behaviour.loads.reduce((s, l) => s + l.amount, 0)}`,
  );
}

function cost(seed: number, count: number, seconds = 60) {
  const town = base(seed, count),
    village = town.placed[0].village,
    parts = new Map<string, number>();
  for (let t = 0; t < 600; ++t) {
    noteOdinInput(town);
    town.advance(1 / 60);
  }
  let last = 0;
  tickProbe.lap = (part) => {
    const now = performance.now();
    if (part !== 'start') parts.set(part, (parts.get(part) ?? 0) + now - last);
    last = now;
  };
  const searches = searchStats.searches,
    ticks = seconds * 60;
  let total = 0,
    worst = 0;
  for (let t = 0; t < ticks; ++t) {
    noteOdinInput(town);
    const from = performance.now();
    town.advance(1 / 60);
    const took = performance.now() - from;
    total += took;
    if (t > 30) worst = Math.max(worst, took);
    if (t % 60 === 0) town.stock(village).wood = town.stock(village).stone = 0;
  }
  tickProbe.lap = null;
  const ms = (v: number) => (v / ticks).toFixed(3);
  console.log(
    `cost  seed ${seed} ${String(count).padStart(3)} workers: tick ${ms(total)} ms (worst ${worst.toFixed(1)}) | ` +
      [...parts].map(([k, v]) => `${k} ${ms(v)}`).join(' | ') +
      ` | path searches ${((searchStats.searches - searches) / seconds).toFixed(1)}/s`,
  );
}

for (const seed of seeds) {
  if (scene === 'stores' || scene === 'all')
    for (const count of [10, 40]) {
      stores(seed, count);
      stores(seed, count, 5, 8);
    }
  if (scene === 'far' || scene === 'all') farSite(seed, 10);
  if (scene === 'tent' || scene === 'all') for (const count of [10]) {
    tent(seed, count);
    tent(seed, count, Structure.Watchtower);
  }
  if (scene === 'band' || scene === 'all') for (const count of [12]) band(seed, count);
  if (scene === 'cost' || scene === 'all') for (const count of [100, 160]) cost(seed, count);
}

/** Who asks for path searches, by the two callers above the search. */
export function callers(seed: number, count: number, seconds = 30) {
  const town = base(seed, count),
    grid = town.grid,
    path = grid.path.bind(grid),
    by = new Map<string, number>();
  for (let t = 0; t < 600; ++t) {
    noteOdinInput(town);
    town.advance(1 / 60);
  }
  grid.path = (...a: Parameters<typeof path>) => {
    const key = new Error().stack!.split('\n').slice(2, 5).map((l) => l.trim().split(' ')[1]).join(' < ');
    by.set(key, (by.get(key) ?? 0) + 1);
    return path(...a);
  };
  for (let t = 0; t < seconds * 60; ++t) {
    noteOdinInput(town);
    town.advance(1 / 60);
    if (t % 60 === 0) town.stock(town.placed[0].village).wood = town.stock(town.placed[0].village).stone = 0;
  }
  for (const [k, v] of [...by].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`${(v / seconds).toFixed(1).padStart(6)}/s ${k}`);
}
if (scene === 'callers') for (const seed of seeds) callers(seed, 100);
