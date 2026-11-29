import { tileHalfHeight, tileHalfWidth, type Point } from './geometry';
import type { WalkGrid } from './walk-paths';
import type { Person } from './person';

/** Minimum total projected walking distance between one rank and its places. Two
 * intersecting straight routes could be shortened by exchanging their ends, so an
 * optimum keeps lateral order too. Run only when taking new places, never per walker or tick. */
export function seatRank(people: readonly Person[], spots: readonly Point[], starts?: readonly Point[]): Person[] {
  const n = people.length;
  if (n < 2) return [...people];
  const costs = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    const from = starts?.[i] ?? people[i].position;
    for (let j = 0; j < n; j++) {
      const dx = spots[j].x - from.x, dy = spots[j].y - from.y;
      costs[i * n + j] = Math.hypot((dx - dy) * tileHalfWidth, (dx + dy) * tileHalfHeight);
    }
  }
  // Shortest augmenting paths in the bipartite assignment. Index zero is the
  // unmatched place; the stable input order decides equal costs deterministically.
  const peoplePrice = new Float64Array(n + 1), spotPrice = new Float64Array(n + 1);
  const owner = new Int32Array(n + 1), previous = new Int32Array(n + 1);
  const slack = new Float64Array(n + 1), used = new Uint8Array(n + 1);
  for (let person = 1; person <= n; person++) {
    owner[0] = person;
    let spot = 0;
    used.fill(0); slack.fill(Infinity);
    do {
      used[spot] = 1;
      const current = owner[spot];
      let delta = Infinity, closest = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cost = costs[(current - 1) * n + j - 1] - peoplePrice[current] - spotPrice[j];
        if (cost < slack[j]) { slack[j] = cost; previous[j] = spot; }
        if (slack[j] < delta) { delta = slack[j]; closest = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { peoplePrice[owner[j]] += delta; spotPrice[j] -= delta; }
        else slack[j] -= delta;
      }
      spot = closest;
    } while (owner[spot]);
    do {
      const last = previous[spot];
      owner[spot] = owner[last]; spot = last;
    } while (spot);
  }
  return Array.from(owner.subarray(1), index => people[index - 1]);
}

function crossings(people: readonly Person[], goals: readonly Point[]): number {
  const side = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  let count = 0;
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
    const a = people[i].position, b = goals[i], c = people[j].position, d = goals[j];
    if (side(a, b, c) * side(a, b, d) < -1e-7 && side(c, d, a) * side(c, d, b) < -1e-7) count++;
  }
  return count;
}

/** Ranks keep their ordered depths. Where one rank would walk through another,
 * let each place keep more of its walker's own side of the formation. At full
 * adjustment they approach along parallel lanes. Walls and the leash bound every choice. */
export function openApproaches(grid: WalkGrid, people: readonly Person[], spots: Point[], anchor: Point, front: Point, reach: number, rankOf: (person: Person) => number): Point[] {
  let best = spots, fewest = crossings(people, spots);
  if (!fewest) return spots;
  const sx = -front.y, sy = front.x;
  const depth = (p: Point) => (p.x - anchor.x) * front.x + (p.y - anchor.y) * front.y;
  const shifts = people.map((p, i) => {
    const from = (p.position.x - anchor.x) * sx + (p.position.y - anchor.y) * sy;
    const to = (spots[i].x - anchor.x) * sx + (spots[i].y - anchor.y) * sy;
    const room = Math.sqrt(Math.max(0, reach * reach - depth(spots[i]) ** 2));
    return Math.max(-room, Math.min(room, from)) - to;
  });
  const ranks = people.map(rankOf);
  const limits = new Map<number, { low: number; high: number }>();
  spots.forEach((p,i) => {
    const d = depth(p), rank = ranks[i], band = limits.get(rank);
    if (band) { band.low = Math.min(band.low,d); band.high = Math.max(band.high,d); }
    else limits.set(rank, { low:d, high:d });
  });
  for (const share of [.5, .85, 1]) {
    const places = spots.map((s, i) => {
      const by = shifts[i] * share;
      const at = { x: s.x + sx * by, y: s.y + sy * by };
      return grid.walkable(at) && grid.clear(anchor, at, Infinity, true) ? at : s;
    });
    // Two almost coincident lanes can share a lateral coordinate. Leave a body's
    // width along the lane while keeping each walker inside its own rank.
    for (let i = 0; i < places.length; i++) {
      const at = places[i], band = limits.get(ranks[i])!;
      const clear = (q: Point) => {
        for (let j = 0; j < i; j++) if ((places[j].x - q.x) ** 2 + (places[j].y - q.y) ** 2 < .32 ** 2) return false;
        return true;
      };
      if (clear(at)) continue;
      for (const step of [.33, -.33, .66, -.66, .99, -.99]) {
        const q = { x: at.x + front.x * step, y: at.y + front.y * step };
        if (depth(q) < band.low - .001 || depth(q) > band.high + .001 || Math.hypot(q.x-anchor.x, q.y-anchor.y) > reach || !clear(q) ||
            !grid.walkable(q) || !grid.clear(anchor, q, Infinity, true)) continue;
        places[i] = q;
        break;
      }
    }
    const hits = crossings(people, places);
    if (hits < fewest) { best = places; fewest = hits; }
    if (!fewest) break;
  }
  return best;
}
