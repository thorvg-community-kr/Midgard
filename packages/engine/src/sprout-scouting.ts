// A site that waits for stone or timber nobody has seen: one tree child at a loose end goes to look for it.
import { isPlayerBuilding } from './faction';
import { distance, type Point } from './geometry';
import type { Person } from './person';
import { scoutPoint, unsourcedMaterial } from './settlement-progression';
import { bounded } from './play-area';
import { isTreeBorn } from './sprout-rules';
import type { Town } from './town';
import type { TownState } from './town-state';

interface Scouting {
  /** When the sites were last looked at, and where the scout is sent (null: nothing is lacking out of sight). */
  at: number;
  goal: Point | null;
  scout: number;
}
const scouting = new WeakMap<TownState, Scouting>();
/** The one tree child out looking, while it is still on its way: nothing on the way turns it aside. */
export function outScouting(town: TownState, p: Person): boolean {
  return scouting.get(town)?.scout === p.id && p.moving() && !p.ordered;
}
/** Seconds between two looks at what the sites lack. */
const lookEvery = 4;

/**
 * Sends `p`, a tree child with nothing to do, toward the nearest ground nobody has seen when a site waits for a
 * material that is nowhere in sight. One goes at a time; the others keep looking for work. Not saved.
 */
export function scoutForSites(town: Town, p: Person): boolean {
  // The whole play area is known from the first frame and nobody of Odin's leaves it: there is nothing to scout.
  if (!isTreeBorn(p) || bounded(town)) return false;
  let state = scouting.get(town);
  if (!state) scouting.set(town, (state = { at: -Infinity, goal: null, scout: -1 }));
  const scout = town.person(state.scout);
  if (scout && scout !== p && scout.health > 0 && scout.moving() && !scout.ordered) return false;
  if (town.time - state.at >= lookEvery || scout === p) {
    state.at = town.time;
    const site = town.placed.find((b) => isPlayerBuilding(b) && !b.built() && unsourcedMaterial(town, b) !== null);
    state.goal = site ? scoutPoint(town, site.center) : null;
  }
  if (!state.goal || distance(state.goal, p.position) < 1 || !town.walkTo(p, state.goal)) return false;
  state.scout = p.id;
  return true;
}
