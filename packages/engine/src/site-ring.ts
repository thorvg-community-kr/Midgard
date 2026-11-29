// Where tree children stand to raise a building: round its whole outline, each in its own place, never in rows.
import { add, distance, point, rotated, type Point } from './geometry';
import { Activity, type Person } from './person';
import type { Building } from './town-models';
import type { TownState } from './town-state';

export const ringRules = {
  /** Tiles between the wall and the first ring, and between the rings. */
  offset: 0.3,
  apart: 0.42,
  /** Tiles between neighbours along a ring. */
  spacing: 0.46,
  rings: 3,
  /** Places farther than this from every taken one count as equally free: then the builder's nearest is taken. */
  spread: 3,
};
interface Ring {
  revision: TownState['walkRevision'];
  /** The places of the first ring, then the second, then the third. */
  spots: Point[];
  /** Which ring each place lies on. */
  ringOf: number[];
  /** Who stands where, by place index. */
  owner: Map<number, number>;
}
const rings = new WeakMap<Building, Ring>();
/** Places round the square outline of a footprint `half` tiles from its middle, `out` tiles outside the wall. */
function around(town: TownState, b: Building, out: number): Point[] {
  const reach = b.footprint().half + out,
    side = 2 * reach,
    count = Math.max(4, Math.round((4 * side) / ringRules.spacing)),
    step = (4 * side) / count,
    spots: Point[] = [];
  // From the middle of the door's side round the outline, so that the first places lie by the door.
  for (let i = 0; i < count; ++i) {
    let along = (i * step + reach) % (4 * side);
    const edge = Math.floor(along / side);
    along -= edge * side;
    const local =
      edge === 0
        ? point(reach - along, reach)
        : edge === 1
          ? point(-reach, reach - along)
          : edge === 2
            ? point(-reach + along, -reach)
            : point(reach, -reach + along);
    const at = add(b.center, rotated(local, b.angle));
    if (town.grid.walkable(at) && town.grid.cost(Math.floor(at.x), Math.floor(at.y)) > 0) spots.push(at);
  }
  return spots;
}
function ringOf(town: TownState, b: Building): Ring {
  let ring = rings.get(b);
  if (!ring || ring.revision !== town.walkRevision) {
    const spots: Point[] = [],
      index: number[] = [];
    for (let k = 0; k < ringRules.rings; ++k)
      for (const at of around(town, b, ringRules.offset + k * ringRules.apart)) {
        spots.push(at);
        index.push(k);
      }
    // Whoever stood somewhere keeps the place nearest the old one.
    const owner = new Map<number, number>();
    if (ring)
      for (const [slot, id] of ring.owner) {
        const was = ring.spots[slot];
        let best = -1;
        spots.forEach((at, i) => {
          if (!owner.has(i) && (best < 0 || distance(at, was) < distance(spots[best], was))) best = i;
        });
        if (best >= 0) owner.set(best, id);
      }
    const made: Ring = { revision: town.walkRevision, spots, ringOf: index, owner };
    rings.set(b, made);
    return made;
  }
  return ring;
}
/** True for someone who works on raising or mending this building now. */
const crewOf = (p: Person, b: Building): boolean =>
  p.health > 0 && ((p.task === Activity.Building && p.taskSite === b.id) || (p.activity === Activity.Building && p.target === b.id));
/**
 * This builder's own place round the site: kept once taken; a newcomer takes the free place of the innermost ring
 * that is farthest from the places already taken, the nearest of equals. Null when the ground round the site has no place left.
 */
export function siteRingSpot(town: TownState, p: Person, b: Building): Point | null {
  const ring = ringOf(town, b);
  let mine = -1;
  for (const [slot, id] of ring.owner) {
    const other = id === p.id ? p : town.person(id);
    if (!other || !crewOf(other, b)) {
      if (id !== p.id) ring.owner.delete(slot);
      else mine = slot;
    } else if (id === p.id) mine = slot;
  }
  if (mine >= 0) return ring.spots[mine];
  // The innermost ring with room; on it the free place farthest from those already taken, so that a crew spreads
  // round the whole outline instead of filling the side it came from. Nearness to the builder breaks a tie.
  const taken = [...ring.owner.keys()].map((slot) => ring.spots[slot]);
  let best = -1,
    score = -Infinity;
  for (const inner of [0, 1, 2]) {
    ring.spots.forEach((at, i) => {
      if (ring.ringOf[i] !== inner || ring.owner.has(i)) return;
      let gap = ringRules.spread;
      for (const other of taken) gap = Math.min(gap, distance(at, other));
      const value = gap - 0.01 * distance(at, p.position);
      if (value > score) [best, score] = [i, value];
    });
    if (best >= 0) break;
  }
  if (best < 0) return null;
  ring.owner.set(best, p.id);
  return ring.spots[best];
}
