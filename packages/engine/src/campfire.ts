import { Structure } from './building-catalog';
import { hostileFoe } from './fight-reach';
import { distance, type Point } from './geometry';
import { creaturesNear } from './nearby-units';
import { f32 } from './numeric';
import { Activity, type Person } from './person';
import type { Building } from './town-models';
import type { TownState } from './town-state';

export const campfireRules = { reach: 2.5, danger: 4.9, healthPerSecond: 0.125 };

/** The nearest burning campfire within `reach` of `at`, or null. */
export function nearestCampfire(buildings: readonly Building[], at: Point, reach: number, accepts?: (fire: Building) => boolean): Building | null {
  let best: Building | null = null,
    near = reach;
  for (const b of buildings) {
    if (b.kind !== Structure.Campfire || !b.built() || b.health <= 0) continue;
    const d = distance(b.center, at);
    if (d <= near && (!accepts || accepts(b))) [best, near] = [b, d];
  }
  return best;
}

const fires = new WeakMap<TownState, { revision: TownState['changes']; list: Building[] }>();
function campfires(town: TownState): readonly Building[] {
  let known = fires.get(town);
  if (!known || known.revision !== town.changes) {
    known = { revision: town.changes, list: town.placed.filter((b) => b.kind === Structure.Campfire) };
    fires.set(town, known);
  }
  return known.list;
}

/** A wounded ally sits where it stands when a friendly fire is near and the ground is safe. */
export function recoverAtCampfire(town: TownState, p: Person, dt: number): boolean {
  if (p.health <= 0 || p.health >= 1 || p.downedAt >= 0 || p.inside || p.crossingDoorway() || p.ordered || p.moving() || p.clearing >= 0)
    return false;
  if (p.activity !== Activity.Idle && p.activity !== Activity.Holding && p.activity !== Activity.Moving) return false;
  const fire = nearestCampfire(campfires(town), p.position, campfireRules.reach,
    (b) => p.faction === b.faction && town.grid.sharesLand(p.position, b.center));
  if (!fire || creaturesNear(town, p.position, campfireRules.danger).some((m) =>
    hostileFoe(m) && distance(p.position, m.position) <= campfireRules.danger && town.grid.sharesLand(p.position, m.position))) return false;
  p.campfireRest = fire.id;
  p.health = Math.min(1, f32(p.health + dt * campfireRules.healthPerSecond));
  return true;
}
