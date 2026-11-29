import { add, contains, distance, normalized, point, rotated, scale, sub, type Point } from './geometry';
import { pastureOutline } from './pasture-geometry';
import { Monster, type Person } from './person';
import type { TownState } from './town-state';

/** Move along the first clear part of the shove and release the way the unit was following. */
export function pushAway(town: TownState, unit: Person | Monster, from: Point, reach: number): void {
  const start = unit.position;
  const away = distance(start, from) < 0.01 ? rotated(point(1, 0), unit.id * 2.39996) : normalized(sub(start, from));
  const pen = unit instanceof Monster && unit.pen >= 0 ? town.building(unit.pen) : null;
  const fence = pen && pastureOutline(pen);
  for (let step = 1; step <= 8; ++step) {
    const next = add(start, scale(away, reach * step / 8));
    if ((fence && !contains(fence, next)) || !town.grid.walkable(next) || !town.grid.clear(start, next, Infinity)) break;
    unit.position = next;
  }
  unit.path = [];
}
