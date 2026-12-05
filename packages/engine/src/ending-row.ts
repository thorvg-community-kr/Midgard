// The ending's row at the shore (the user, 2026-12-06: when the game is cleared every unit, whatever its work, state or
// place, runs like Odin to watch the water turn, and jumps in place there). Once the ending gives each tree child its
// place, nothing else moves it: no work, formation place, leash, defence, leisure, mending, merge or skill. Kept in
// memory only; the ending gives the places again after a load.
import { distance, point, type Point } from './geometry';
import { Activity, type Person } from './person';
import { emptyIntoPool } from './odin-pouch';
import type { Town } from './town';
import type { TownState } from './town-state';

const rows = new WeakMap<TownState, Map<number, Point>>();
/** Gives the tree children their places in the ending's row, once; later calls keep the places given. */
export function setEndingRow(town: TownState, places: ReadonlyMap<number, Point>): void {
  if (!rows.has(town)) rows.set(town, new Map(places));
}
/** True once the ending holds the tree children. */
export const endingHolds = (town: TownState): boolean => rows.has(town);
/** The place in the row of a tree child, if the ending holds it. */
export const endingPlace = (town: TownState, p: Person): Point | undefined => rows.get(town)?.get(p.id);
/** Once a tick for a tree child the ending holds: runs to its place and stands there. */
export function stepEndingRow(town: Town, p: Person, place: Point, dt: number): void {
  p.swing = null;
  p.workStroke = null;
  if (p.inside) {
    p.inside = false;
    p.position = point(p.entrance.x, p.entrance.y);
    p.doorway = 0;
  }
  if (p.carrying > 0 || p.inventory.length) emptyIntoPool(town, p);
  p.task = Activity.Idle;
  p.taskSite = p.tree = p.foe = p.supplyTarget = p.attackPerson = -1;
  p.hunting = false;
  p.autoMode = false;
  const spot = town.grid.nearestWalkable(place);
  if (distance(p.position, spot) <= 0.15) {
    p.path = [];
    p.activity = Activity.Idle;
    p.until = p.scheduleAt = town.time + 1;
    return;
  }
  if (!p.moving() || distance(p.goal, spot) > 0.05) {
    if (!town.walkTo(p, spot)) {
      p.path = [];
      return;
    }
    p.goal = point(spot.x, spot.y);
  }
  p.activity = Activity.Moving;
  town.walk(p, dt);
}
