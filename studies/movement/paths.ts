// Measures where path searches cost: how many a second, how long, the worst tick, and who asks. Not a test.
//   studies/movement/run.sh paths [base|siege|follow|all] [seconds]
import { performance } from 'node:perf_hooks';
import { Town } from '../../packages/engine/src/town';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { Calling, Race, Role } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { point, type Point } from '../../packages/engine/src/geometry';
import { addInventory } from '../../packages/engine/src/equipment';
import { setShare, postBand } from '../../packages/engine/src/odin-band';
import { RaidKind } from '../../packages/engine/src/raid-progression';
import { gateOrder } from '../../packages/engine/src/gate-progression';
import { searchStats } from '../../packages/engine/src/walk-paths';

const dt = 1 / 60,
  seconds = Number(process.argv[3] ?? 40);

function child(town: Town, at: Point, item: string): void {
  const p = town.makePerson(Role.Resident, Calling.Settler, town.grid.nearestWalkable(at), Race.TreeBorn);
  if (item && addInventory(p, item)) p.equipment[item.includes('axe') || item.includes('pick') ? 'tool1' : 'weapon'] = p.inventory.findIndex((s) => s?.item === item) + 1;
  p.autoMode = true;
  town.folk.push(p);
}
function base(): Town {
  const town = newOdinTown(5),
    camp = town.world.camp();
  town.place(Structure.Camp, camp, 0);
  for (const b of town.placed) b.progress = 1;
  ++town.changes;
  town.stock().food = 4000;
  town.reveal(camp.x, camp.y, 40);
  return town;
}
const ring = (c: Point, i: number, gap: number) => point(c.x + Math.cos(i * 2.4) * (gap + 0.45 * Math.sqrt(i)), c.y + Math.sin(i * 2.4) * (gap + 0.45 * Math.sqrt(i)));

interface Run {
  town: Town;
  step: (tick: number) => void;
}
const scenes: Record<string, () => Run> = {
  /** Sixty tree children at work round the camp, two sites, the stores emptied every second. */
  base: () => {
    const town = base(),
      camp = town.world.camp(),
      items = ['wooden-axe', 'wooden-pickaxe', '', 'wooden-axe'];
    for (let i = 0; i < 60; ++i) child(town, ring(camp, i, 1.5), items[i % 4]);
    setShare(town, 0);
    for (const [kind, dx, dy] of [[Structure.Tent, 5, 3], [Structure.Tent, -5, 4], [Structure.Tent, 2, -6]] as const)
      for (let r = 0; r < 6 && !town.place(kind, point(camp.x + dx + r, camp.y + dy), 0); ++r);
    return { town, step: (i) => { if (i % 60 === 0) town.stock().wood = town.stock().stone = 0; } };
  },
  /** The night's wave from the first place, twice, against forty posted tree children and the camp. */
  siege: () => {
    const town = base(),
      camp = town.world.camp(),
      odin = odinOf(town)!,
      items = ['wooden-sword', 'wooden-sword', 'short-bow', 'wooden-spear'];
    for (let i = 0; i < 40; ++i) child(town, ring(point(camp.x + 3, camp.y), i, 0.6), items[i % 4]);
    setShare(town, 1);
    odin.position = town.grid.nearestWalkable(point(camp.x + 3, camp.y));
    const gate = gateOrder(town)[0];
    town.open[gate] = 1;
    for (let i = 0; i < 60; ++i) town.advance(dt);
    postBand(town);
    return {
      town,
      step: (i) => {
        for (const p of town.folk) if (p.health > 0) { p.health = 1; p.downedAt = -1; }
        if (i % 1200 === 0) town.summonRaid(RaidKind.Pack, [gate]);
        if (i % 300 === 150) town.sendPack(gate);
      },
    };
  },
  /** Forty tree children follow Odin on a long walk through forest and back. */
  follow: () => {
    const town = base(),
      camp = town.world.camp(),
      items = ['wooden-sword', 'short-bow', '', 'wooden-spear'];
    for (let i = 0; i < 40; ++i) child(town, ring(camp, i, 2), items[i % 4]);
    setShare(town, 1);
    const ways = [point(1, 0), point(0, 1), point(-1, 0.3), point(0, -1), point(1, 1)];
    return { town, step: (i) => steerOdin(town, ways[Math.floor(i / 240) % ways.length]) };
  },
};

function measure(name: string): void {
  const { town, step } = scenes[name]();
  const grid = town.grid as unknown as { path: (...args: unknown[]) => Point[] },
    path = grid.path.bind(grid);
  const callers = new Map<string, { n: number; ms: number }>(),
    times: number[] = [];
  let tickSearch = 0,
    worstTick = 0,
    worstTickTotal = 0,
    total = 0,
    lengthSum = 0;
  grid.path = (...args: unknown[]) => {
    const t = performance.now(),
      result = path(...args),
      took = performance.now() - t;
    tickSearch += took;
    if (took > 1 && process.argv.includes('--slow')) {
      const [a, b] = args as Point[];
      console.log(`    slow ${took.toFixed(2)} ms from ${a.x.toFixed(1)},${a.y.toFixed(1)} to ${b.x.toFixed(1)},${b.y.toFixed(1)} (${Math.hypot(b.x - a.x, b.y - a.y).toFixed(1)} tiles) -> ${result.length} points; ${new Error().stack!.split('\n')[2].trim()}`);
    }
    times.push(took);
    lengthSum += result.length;
    const frame = new Error().stack!.split('\n')[2] ?? '',
      who = frame.trim().replace(/^at /, '').replace(/ \(.*$/, '').replace(/^Town\./, '');
    const c = callers.get(who) ?? { n: 0, ms: 0 };
    c.n++;
    c.ms += took;
    callers.set(who, c);
    return result;
  };
  for (let i = 0; i < 300; ++i) {
    step(i);
    town.advance(dt);
  }
  times.length = 0;
  callers.clear();
  searchStats.expanded = searchStats.searches = searchStats.capped = 0;
  const ticks = Math.round(seconds / dt);
  for (let i = 0; i < ticks; ++i) {
    step(i + 300);
    tickSearch = 0;
    const t = performance.now();
    town.advance(dt);
    const took = performance.now() - t;
    total += took;
    if (tickSearch > worstTick) {
      worstTick = tickSearch;
      worstTickTotal = took;
    }
  }
  const sorted = [...times].sort((a, b) => a - b),
    sum = times.reduce((s, v) => s + v, 0),
    q = (f: number) => (sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] ?? 0).toFixed(3);
  console.log(
    `${name.padEnd(7)} searches ${(times.length / seconds).toFixed(1)}/s, ${(sum / ticks).toFixed(3)} ms a tick of ${(total / ticks).toFixed(3)}; ` +
      `each median ${q(0.5)} p99 ${q(0.99)} max ${q(1)} ms; worst tick ${worstTick.toFixed(2)} ms in searches (tick ${worstTickTotal.toFixed(2)} ms); ` +
      `expanded ${(searchStats.expanded / Math.max(1, searchStats.searches)).toFixed(0)} cells a search (${searchStats.searches} A*, ${searchStats.capped} at the limit); ` +
      `points ${(lengthSum / Math.max(1, times.length)).toFixed(1)}; monsters ${town.beasts.filter((m) => m.health > 0).length}`,
  );
  for (const [who, c] of [...callers].sort((a, b) => b[1].ms - a[1].ms).slice(0, 6))
    console.log(`          ${who.padEnd(40)} ${(c.n / seconds).toFixed(1)}/s  ${(c.ms / ticks).toFixed(3)} ms a tick`);
}
/** Searches between fixed pairs of places on the map, by distance: what one long search costs. */
function routes(): void {
  const town = base(),
    grid = town.grid,
    w = town.world.width(),
    h = town.world.height();
  let seed = 12345;
  const rand = () => ((seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 4294967296;
  const pick = (): Point => {
    for (;;) {
      const at = point(Math.floor(rand() * w) + 0.5, Math.floor(rand() * h) + 0.5);
      if (grid.walkable(at)) return at;
    }
  };
  console.log(`map ${w} x ${h}`);
  for (const [low, high] of [[5, 15], [15, 40], [40, 80], [80, 160]]) {
    const pairs: [Point, Point][] = [];
    while (pairs.length < 40) {
      const a = pick(),
        b = pick(),
        d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d >= low && d < high && grid.sharesLand(a, b)) pairs.push([a, b]);
    }
    for (const [a, b] of pairs) grid.path(a, b, true);
    searchStats.expanded = searchStats.searches = searchStats.capped = 0;
    const times: number[] = [];
    let found = 0,
      cost = 0,
      corners = 0,
      turning = 0;
    for (let round = 0; round < 3; ++round)
      for (const [a, b] of pairs) {
        const t = performance.now(),
          was = searchStats.expanded,
          route = grid.path(a, b, true);
        times.push(performance.now() - t);
        if (round === 2 && process.argv.includes('--slow') && times[times.length - 1] > 1.5)
          console.log(`    slow pair ${a.x},${a.y} -> ${b.x},${b.y}: ${times[times.length - 1].toFixed(2)} ms, ${searchStats.expanded - was} cells, ${route.length} points`);
        if (round === 0 && route.length) {
          ++found;
          corners += Math.max(0, route.length - 2);
          for (let k = 2; k < route.length; ++k) {
            const ax = route[k - 1].x - route[k - 2].x, ay = route[k - 1].y - route[k - 2].y, bx = route[k].x - route[k - 1].x, by = route[k].y - route[k - 1].y;
            if (Math.hypot(ax, ay) > 1e-6 && Math.hypot(bx, by) > 1e-6) turning += Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) * 180 / Math.PI;
          }
          cost += (grid as unknown as { travelCost(r: Point[], boots: null): number }).travelCost(route, null);
        }
      }
    // Each pair's best of three rounds: what the search costs, without a collection that happened to fall in it.
    const best = pairs.map((_, k) => Math.min(times[k], times[k + pairs.length], times[k + 2 * pairs.length])).sort((x, y) => x - y);
    times.sort((x, y) => x - y);
    console.log(`    best of three: median ${best[best.length >> 1].toFixed(3)} ms, worst pair ${best[best.length - 1].toFixed(3)} ms`);
    console.log(
      `  ${String(low).padStart(3)}-${String(high).padEnd(3)} tiles: median ${times[times.length >> 1].toFixed(3)} ms, max ${times[times.length - 1].toFixed(3)} ms, ` +
        `expanded ${(searchStats.expanded / Math.max(1, searchStats.searches)).toFixed(0)} cells, ${searchStats.capped} at the limit; found ${found}/40, route cost ${(cost / Math.max(1, found)).toFixed(2)}, corners ${(corners / Math.max(1, found)).toFixed(1)}, turning ${(turning / Math.max(1, found)).toFixed(0)} degrees`,
    );
  }
}
const which = process.argv[2] ?? 'all';
if (which === 'routes') routes();
else for (const name of which === 'all' ? Object.keys(scenes) : [which]) measure(name);
