// Where particles come from, as the rest of the renderer asks for them: a burst at a point, a burst on a unit that
// it then follows, bursts along a line (a trail) or over an area, and a steady stream. Nothing is born out of sight,
// and with reduced motion nothing ambient or of work is born at all.
import { project, type Point } from '../../../engine/src/geometry';
import { hash01 } from '../../../engine/src/numeric';
import type { Town } from '../../../engine/src/town';
import type { WorldRendererState } from '../world-renderer-state';
import { recipes, type RecipeName } from './particle-recipes';
import { Priority, type Recipe } from './particle-recipe';
import { particlesOf, type Burst } from './particle-system';

/** Whether a burst at `foot` could be seen: in sight and within `margin` screen pixels of the view. */
export function inSight(s: WorldRendererState, foot: Point, margin = 96, lift = 0): boolean {
  if (!s.mistLifted && s.fogged && s.currentVisibility.sample(foot) < 119) return false;
  if (!s.viewWidth || !s.viewHeight) return true;
  const at = project(foot.x, foot.y),
    screen = s.view.toScreen({ x: at.x, y: at.y - lift }, s.viewWidth, s.viewHeight);
  return screen.x > -margin && screen.y > -margin && screen.x < s.viewWidth + margin && screen.y < s.viewHeight + margin * 2;
}
const still = (s: WorldRendererState, name: RecipeName) => {
  const recipe = recipes[name] as Recipe;
  return s.reducedMotion && (recipe.priority <= Priority.Work || recipe.skipWithReducedMotion);
};
const windOf = (town: Town) => town.climate?.().wind ?? 0;

/** One burst of `name` at a point; how many particles were born. */
export function burstAt(s: WorldRendererState, town: Town, name: RecipeName, burst: Burst): number {
  if (still(s, name) || !inSight(s, burst.visibleFrom ?? burst.foot, 96, burst.lift ?? 0)) return 0;
  return particlesOf(s, town).burst(name, burst, s.view.zoom, windOf(town));
}
/** A burst on a person that moves with them for its whole life. */
export function burstOn(s: WorldRendererState, town: Town, name: RecipeName, person: number, burst: Burst): number {
  return burstAt(s, town, name, { ...burst, follow: person });
}
/** Bursts along a line from `from` to `to` (tiles), one every `spacing` tiles: a trail. */
export function burstAlong(s: WorldRendererState, town: Town, name: RecipeName, from: Point, to: Point, spacing: number, burst: Omit<Burst, 'foot'>): number {
  const length = Math.hypot(to.x - from.x, to.y - from.y),
    steps = Math.max(1, Math.round(length / spacing));
  let made = 0;
  for (let k = 0; k <= steps; k++) {
    const u = k / steps;
    made += burstAt(s, town, name, { ...burst, foot: { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u }, seed: (burst.seed + k * 7919) >>> 0 });
  }
  return made;
}
/** `count` bursts scattered over a ground ellipse of `radius` tiles about `center`. */
export function burstOver(s: WorldRendererState, town: Town, name: RecipeName, center: Point, radius: number, count: number, burst: Omit<Burst, 'foot'>): number {
  let made = 0;
  for (let k = 0; k < count; k++) {
    const a = hash01(burst.seed, k, 1, 0xa7ea) * Math.PI * 2,
      r = radius * Math.sqrt(hash01(burst.seed, k, 2, 0xa7ea));
    made += burstAt(s, town, name, { ...burst, foot: { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r }, seed: (burst.seed + k * 104729) >>> 0 });
  }
  return made;
}
/** Keeps a stream going from a point while it is asked for each frame (`key` names it). */
export function streamAt(s: WorldRendererState, town: Town, key: string, name: RecipeName, rate: number, burst: Burst, phase = 0): void {
  if (still(s, name) || !inSight(s, burst.foot, 160, burst.lift ?? 0)) return;
  particlesOf(s, town).stream(key, name, rate, burst, s.view.zoom, windOf(town), phase);
}
