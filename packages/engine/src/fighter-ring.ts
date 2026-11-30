// Where a tree child stands to strike a monster: round it, each in its own place, as builders stand round a site
// (`site-ring.ts`). A blade's first ring lies at the foe's body, within its reach; a long haft that reaches over it
// takes the second; whoever finds every place it can strike from taken takes another foe within its own reach, else
// waits in the next ring. A bow or a staff keeps its range and takes its own place on an arc there. A place once
// taken is kept while the fight lasts. Nothing is saved: a load seats everyone again.
import { Footprint, add, distance, point, rotated, segmentsCross, type Point } from './geometry';
import { meleeContact, contactReach } from './monster-engagement';
import { creaturesNear, peopleNear } from './nearby-units';
import { Activity, type Monster, type Person } from './person';
import { bodyOf, personNotice } from './fight-reach';
import type { TownState } from './town-state';

export const fighterRingRules = {
  /** Tiles between two fighters' places, round one foe or two. */
  spacing: 0.34,
  /** Tiles between the rings. */
  apart: 0.34,
  rings: 3,
  /** Off its place by more than this a fighter steps back to it; it stands once this near. */
  stirred: 0.12,
  settled: 0.04,
  /** One who waits in an outer ring follows its place more loosely. */
  waitStirred: 0.3,
  /** Seconds between a fighter's looks: for a place to strike from while it waits, for room while it stands. */
  retry: 0.5,
  /** Tiles beyond its reach and the foe's body from which a fighter goes to its place instead of to the foe. */
  approach: 1.2,
  /** A shot is loosed from this share of the range, and a ring of archers a step nearer each. */
  range: 0.85,
  /** A foe with as many blades round it as its first ring has places looks this many tiles farther to another blade,
   * and this much more for each one past them, so the crowd spreads over the foes instead of piling on one. */
  crowded: 1.2,
  crowdedMore: 0.3,
};
interface Arm {
  reach: number;
  ranged: boolean;
}
interface Seat {
  person: Person;
  arm: Arm;
  angle: number;
  ring: number;
  /** Standing in its place: it does not step for less than `stirred`. */
  settled: boolean;
  lookAt: number;
  /** When a fighter held by a bite looks again whether its place is within the bite. */
  biteAt: number;
  /** A bow sent on from where another stood: it stands again only in its place. */
  moved: boolean;
}
const seatsOf = new WeakMap<Monster, Map<number, Seat>>();
export interface RingTown extends TownState {
  walk(p: Person, dt: number): void;
  walkTo(p: Person, at: Point): boolean;
}
/**
 * How far from the foe's middle one stands in `ring`. A blade: at the foe's body, never beyond its reach, then a ring a
 * step farther out. A bow or a staff: at its range, then a ring a step nearer, never into the blades.
 */
export function ringRadius(arm: Arm, m: Monster, ring: number): number {
  const body = Math.max(bodyOf(m), 0.18);
  if (arm.ranged) return Math.max(body + 2 * fighterRingRules.apart, arm.reach * fighterRingRules.range - ring * fighterRingRules.apart);
  return Math.min(arm.reach * 0.9, body) + ring * fighterRingRules.apart;
}
const strikesFrom = (arm: Arm, m: Monster, ring: number): boolean => ringRadius(arm, m, ring) <= arm.reach;
const placeOf = (m: Monster, s: Pick<Seat, 'arm' | 'angle' | 'ring'>): Point => {
  const radius = ringRadius(s.arm, m, s.ring);
  return add(m.position, point(Math.cos(s.angle) * radius, Math.sin(s.angle) * radius));
};
/** Whoever still fights this foe from a place: the dead, the gone and those who turned to another are let go here. */
function seated(m: Monster): Map<number, Seat> {
  let seats = seatsOf.get(m);
  if (!seats) seatsOf.set(m, (seats = new Map()));
  for (const [id, seat] of seats) {
    const p = seat.person;
    if (p.health <= 0 || p.inside || p.foe !== m.id || p.activity !== Activity.Fighting) seats.delete(id);
  }
  return seats;
}
/** Someone else who stands fighting within a place's room of `at`. */
function standsAt(town: TownState, p: Person, at: Point, besides: (q: Person) => boolean): boolean {
  for (const q of peopleNear(town, at, fighterRingRules.spacing))
    if (q !== p && q.health > 0 && q.activity === Activity.Fighting && !q.moving() && besides(q) &&
      distance(q.position, at) < fighterRingRules.spacing) return true;
  return false;
}
/** Enter from this side of the foe. A neighbour already approaching a place
 * keeps its lane. If the arc is crowded, take the nearest free place with the fewest crossings. */
function freePlace(town: TownState, p: Person, arm: Arm, m: Monster, ring: number, seats: ReadonlyMap<number, Seat>): number | null {
  const radius = ringRadius(arm, m, ring),
    from = Math.atan2(p.position.y - m.position.y, p.position.x - m.position.x),
    step = (0.7 * fighterRingRules.spacing) / radius,
    tries = Math.min(24, Math.ceil(Math.PI / step)),
    taken: Point[] = [], approaches: { from: Point; to: Point }[] = [];
  for (const seat of seats.values()) {
    if (seat.person === p) continue;
    const to = placeOf(m, seat);
    taken.push(to);
    if (!seat.settled) approaches.push({ from: seat.person.position, to });
  }
  let best: number | null = null, fewest = Infinity;
  for (let k = 0; k <= tries; ++k)
    for (const sign of k ? [1, -1] : [1]) {
      const angle = from + sign * k * step,
        at = placeOf(m, { arm, angle, ring });
      if (taken.some((t) => distance(t, at) < fighterRingRules.spacing)) continue;
      if (!town.grid.walkable(at) || !town.grid.clear(m.position, at, Infinity, true)) continue;
      // Someone standing there, for this foe or another, keeps it.
      if (standsAt(town, p, at, () => true)) continue;
      let crossings = 0;
      for (const path of approaches) if (segmentsCross(p.position, at, path.from, path.to)) crossings++;
      // A straight chord through the monster would undo an otherwise clear approach.
      if (Math.abs(k * step) > Math.PI / 2) crossings += approaches.length + 1;
      if (!crossings) return angle;
      if (crossings < fewest) { best = angle; fewest = crossings; }
    }
  return best;
}
/** The rings in the order they are tried: a long haft's over the first before the first, then the rings that wait. */
function ringsFor(arm: Arm, m: Monster): number[] {
  const striking: number[] = [],
    waiting: number[] = [];
  for (let k = 0; k < fighterRingRules.rings; ++k) (strikesFrom(arm, m, k) ? striking : waiting).push(k);
  return arm.ranged ? striking : [...striking.reverse(), ...waiting];
}
function take(town: TownState, p: Person, arm: Arm, m: Monster, strikingOnly: boolean): Seat | null {
  const seats = seated(m);
  for (const ring of ringsFor(arm, m)) {
    if (strikingOnly && !strikesFrom(arm, m, ring)) break;
    const angle = freePlace(town, p, arm, m, ring, seats);
    if (angle === null) continue;
    const seat: Seat = { person: p, arm, angle, ring, settled: false, lookAt: town.time + fighterRingRules.retry + (p.id % 5) * 0.05, biteAt: 0, moved: false };
    seats.set(p.id, seat);
    return seat;
  }
  return null;
}
/** Another foe within `p`'s own reach with a place to strike from, the nearest first. */
function elsewhere(town: TownState, p: Person, arm: Arm, from: Monster, fightable: (m: Monster) => boolean): { foe: Monster; seat: Seat } | null {
  const near = creaturesNear(town, p.position, arm.reach + 1.5, true)
    .filter((m) => m !== from && m.animal === null && fightable(m) && distance(m.position, p.position) <= personNotice(p, m))
    .sort((a, b) => distance(a.position, p.position) - distance(b.position, p.position) || a.id - b.id);
  // The nearest few: farther ones are seldom free when these are not, and each look costs.
  for (const m of near.slice(0, 4)) {
    const seat = take(town, p, arm, m, true);
    if (seat) return { foe: m, seat };
  }
  return null;
}
export interface Stand {
  foe: Monster;
  /** It stands where it can strike. */
  strikes: boolean;
}
/**
 * Seats `p` round `foe` and steps it to its place. Null while it is still farther off than its approach: then it comes
 * at the foe as before. With `free`, one that waits may take another foe within its own reach that has room; a foe
 * chosen by an order is kept.
 */
export function standToFight(town: RingTown, p: Person, foe: Monster, reach: number, ranged: boolean, dt: number,
  free: boolean, fightable: (m: Monster) => boolean): Stand | null {
  const arm: Arm = { reach, ranged };
  let m = foe,
    seat = seated(m).get(p.id);
  if (!seat && distance(p.position, m.position) > ringRadius(arm, m, 0) + bodyOf(m) + fighterRingRules.approach) return null;
  if (seat) {
    seat.arm = arm;
    if (town.time >= seat.lookAt) {
      seat.lookAt = town.time + fighterRingRules.retry;
      // Waiting: a place to strike from round this foe, else another foe within reach with room. Standing where
      // another stands (the foe was shoved, a neighbour's foe came close): the later of the two moves on round.
      const waiting = !strikesFrom(arm, m, seat.ring),
        crowded = seat.settled && standsAt(town, p, ranged ? p.position : placeOf(m, seat), (q) => q.id < p.id);
      if (waiting || crowded) {
        const kept = seat;
        seated(m).delete(p.id);
        const other = take(town, p, arm, m, true) ?? (free ? elsewhere(town, p, arm, m, fightable) : null);
        if (other && 'foe' in other) {
          m = other.foe;
          seat = other.seat;
        } else if (other) seat = other;
        else if (crowded) seat = take(town, p, arm, m, false) ?? kept;
        else seat = kept;
        if (seat === kept) seated(m).set(p.id, kept);
        else seat.moved = crowded;
      }
    }
  } else {
    const first = take(town, p, arm, m, true),
      other = first || !free ? null : elsewhere(town, p, arm, m, fightable);
    if (other) {
      m = other.foe;
      seat = other.seat;
    } else seat = first ?? take(town, p, arm, m, false) ?? undefined;
    if (!seat) return null;
  }
  p.foe = m.id;
  step(town, p, m, seat, dt);
  return { foe: m, strikes: strikesFrom(arm, m, seat.ring) };
}
/** To its place and no farther. */
function step(town: RingTown, p: Person, m: Monster, seat: Seat, dt: number): void {
  const at = placeOf(m, seat),
    off = distance(p.position, at);
  if (seat.arm.ranged) {
    // A bow goes to its place and from there keeps where it stands while the foe is in range: it does not follow every
    // step of the foe round the arc.
    if (distance(p.position, m.position) > seat.arm.reach) seat.settled = false;
    else if (!seat.settled) seat.settled = off < fighterRingRules.stirred || (!seat.moved && !standsAt(town, p, p.position, () => true));
    if (seat.settled) seat.moved = false;
  } else if (off > (strikesFrom(seat.arm, m, seat.ring) ? fighterRingRules.stirred : fighterRingRules.waitStirred)) {
    // One a monster stands against keeps within its bite, so that the bite is not broken: it steps only to a place
    // there. Looked at now and then while it waits so.
    if (!seat.settled || town.time >= seat.biteAt) {
      seat.settled = !withinBites(town, p, at);
      seat.biteAt = town.time + 0.25;
    }
  } else if (off < fighterRingRules.settled) seat.settled = true;
  if (seat.settled) {
    p.path = [];
    return;
  }
  if (town.grid.clear(p.position, at, Infinity, true)) p.path = [at];
  else if (!p.path.length || distance(p.path[p.path.length - 1], at) > 0.3) {
    if (!town.walkTo(p, at)) {
      p.path = [];
      return;
    }
  }
  town.walk(p, dt);
  if (distance(p.position, at) < fighterRingRules.settled) seat.settled = true;
}
/** True when `at` is within the bite of every monster that stands against `p`. */
function withinBites(town: TownState, p: Person, at: Point): boolean {
  for (const m of creaturesNear(town, p.position, contactReach + 0.05))
    if (meleeContact(m) === p && distance(m.position, at) > contactReach * 0.9) return false;
  return true;
}
/** How much farther `m` looks to `p` for the others already fighting it from a place: nothing while its first ring
 * still has room. */
export function crowdedBy(m: Monster, p: Person): number {
  const seats = seatsOf.get(m);
  if (!seats) return 0;
  let n = 0;
  for (const seat of seats.values()) {
    const q = seat.person;
    if (q !== p && q.foe === m.id && q.health > 0 && q.activity === Activity.Fighting) ++n;
  }
  const room = Math.max(3, Math.floor((2 * Math.PI * Math.max(bodyOf(m), 0.18)) / fighterRingRules.spacing));
  return n < room ? 0 : fighterRingRules.crowded + (n - room) * fighterRingRules.crowdedMore;
}
/** The ring `p` stands in round `m`, or -1 when it has no place there. */
export function ringOf(m: Monster, p: Person): number {
  return seatsOf.get(m)?.get(p.id)?.ring ?? -1;
}
/** Where `p`'s place round `m` is now, or null. */
export function placeRound(m: Monster, p: Person): Point | null {
  const seat = seatsOf.get(m)?.get(p.id);
  return seat ? placeOf(m, seat) : null;
}

// Round a hostile place's structure: the same, round the square of its stones instead of a body.

interface WallSeat {
  person: Person;
  at: Point;
  ring: number;
  settled: boolean;
}
const wallSeats = new WeakMap<TownState, Map<number, Map<number, WallSeat>>>();
/** Places round the square `wall`, `out` tiles outside it, from the side facing `from` round both ways. */
function roundWall(wall: Footprint, out: number, from: Point): Point[] {
  const reach = wall.half + out,
    side = 2 * reach,
    count = Math.max(4, Math.round((4 * side) / fighterRingRules.spacing)),
    step = (4 * side) / count,
    spots: Point[] = [];
  for (let i = 0; i < count; ++i) {
    let along = i * step;
    const edge = Math.floor(along / side);
    along -= edge * side;
    const local =
      edge === 0 ? point(-reach + along, -reach) : edge === 1 ? point(reach, -reach + along) : edge === 2 ? point(reach - along, reach) : point(-reach, reach - along);
    spots.push(add(wall.center, rotated(local, wall.angle)));
  }
  return spots.sort((a, b) => distance(a, from) - distance(b, from));
}
/**
 * `p`'s own place round a place's structure: a blade within its reach of the stones, a bow at its range; kept once
 * taken; the nearest free one of the innermost ring it can strike from first, else one that waits farther out.
 */
export function wallPlace(town: TownState, p: Person, gate: number, wall: Footprint, reach: number, ranged: boolean,
  attacking: (q: Person) => boolean): { at: Point; strikes: boolean } | null {
  let byGate = wallSeats.get(town);
  if (!byGate) wallSeats.set(town, (byGate = new Map()));
  let seats = byGate.get(gate);
  if (!seats) byGate.set(gate, (seats = new Map()));
  for (const [id, seat] of seats) if (seat.person.health <= 0 || seat.person.inside || !attacking(seat.person)) seats.delete(id);
  const outOf = (ring: number) =>
    ranged ? Math.max(0.3, reach * fighterRingRules.range - ring * fighterRingRules.apart) : Math.min(reach * 0.8, 0.3) + ring * fighterRingRules.apart;
  let seat = seats.get(p.id);
  if (!seat) {
    const taken = [...seats.values()].map((s) => s.at);
    for (let ring = 0; ring < fighterRingRules.rings + 1 && !seat; ++ring)
      for (const at of roundWall(wall, outOf(ring), p.position)) {
        if (taken.some((t) => distance(t, at) < fighterRingRules.spacing)) continue;
        if (!town.grid.walkable(at) || !town.grid.clear(at, wall.closestPoint(at), Infinity, true)) continue;
        seat = { person: p, at, ring, settled: false };
        seats.set(p.id, seat);
        break;
      }
    if (!seat) return null;
  }
  const off = distance(p.position, seat.at);
  if (off > fighterRingRules.stirred) seat.settled = false;
  else if (off < fighterRingRules.settled) seat.settled = true;
  return { at: seat.at, strikes: distance(seat.at, wall.closestPoint(seat.at)) <= reach };
}
/** True when `p` stands in its place round the structure and need not step. */
export function atWallPlace(town: TownState, p: Person, gate: number): boolean {
  return wallSeats.get(town)?.get(gate)?.get(p.id)?.settled ?? false;
}
