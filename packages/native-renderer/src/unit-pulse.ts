// A tree child's one quick hop when something lands on it: a veteran's mark earned or an upgrade taken
// (`unit-deeds-look.ts`). Drawn by `world-sprouts.ts` with the hop clip. Memory only.
import type { WorldRendererState } from './world-renderer-state';

export const pulseRules = { seconds: 0.3 };
const pulses = new WeakMap<WorldRendererState, Map<number, number>>();

/** Starts a hop for `id` at world time `at` (may lie a little ahead, for a wave). */
export function pulse(s: WorldRendererState, id: number, at: number): void {
  let map = pulses.get(s);
  if (!map) pulses.set(s, (map = new Map()));
  map.set(id, at);
}
/** Where `id` is in its hop (0 to 1), or -1. */
export function pulsePhase(s: WorldRendererState, id: number, now: number): number {
  const map = pulses.get(s), at = map?.get(id);
  if (at === undefined) return -1;
  const t = (now - at) / pulseRules.seconds;
  if (t >= 1 || t < -5) map!.delete(id);
  return t >= 0 && t < 1 ? t : -1;
}
