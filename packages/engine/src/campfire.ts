// A campfire is a building of its own, as many as the player likes; the camp has no fire. Its light, smoke and murmur
// are the renderer's and the mixer's; a bard's evening phrase eases those who hear it by a fire.
import { Structure } from './building-catalog';
import { distance, type Point } from './geometry';
import type { Building } from './town-models';

/** The nearest burning campfire within `reach` of `at`, or null. */
export function nearestCampfire(buildings: readonly Building[], at: Point, reach: number): Building | null {
  let best: Building | null = null,
    near = reach;
  for (const b of buildings) {
    if (b.kind !== Structure.Campfire || !b.built()) continue;
    const d = distance(b.center, at);
    if (d <= near) [best, near] = [b, d];
  }
  return best;
}
