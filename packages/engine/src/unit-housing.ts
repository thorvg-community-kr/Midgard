import { canControl } from './faction';
import { TownState } from './town-state';
import { Person, Activity } from './person';
import { Point, point, add, sub, scale, normalized } from './geometry';
import { f32 as f } from './numeric';
export interface HousingTown extends TownState {
  setOrder(p: Person, task: Activity, site?: number): void;
  walkTo(p: Person, to: Point): boolean;
  arrive(p: Person): void;
}
/** Out of a building by its doorway, to a reachable point on its apron; true when someone was sent. */
export function orderLeave(this: HousingTown, ids: number[]): boolean {
  let any = false;
  for (const p of this.folk) {
    if (!canControl(p, this.controlFaction) || !ids.includes(p.id)) continue;
    if (!p.inside && !p.crossingDoorway()) continue;
    const outside = p.entrance,
      direction = normalized(sub(outside, p.threshold)),
      side = point(-direction.y, direction.x);
    let goal: Point | null = null;
    // A fixed half-tile step can land inside the house across a narrow road.
    // Test reachable points on the actual apron, never snap behind that wall.
    for (const lateral of [0, .2, -.2, .4, -.4]) {
      for (const forward of [.5, .3, .15, 0]) {
        const candidate = add(add(outside, scale(direction, f(forward))), scale(side, f(lateral)));
        if (!this.grid.walkable(candidate) || !this.grid.clear(outside, candidate, Infinity) ||
          !this.walkTo(p, candidate)) continue;
        goal = candidate;
        break;
      }
      if (goal) break;
    }
    if (!goal) continue;
    this.setOrder(p, Activity.Holding);
    p.autoMode = false;
    p.goal = goal;
    p.activity = Activity.Moving;
    if (!p.moving()) this.arrive(p);
    any = true;
  }
  return any;
}
