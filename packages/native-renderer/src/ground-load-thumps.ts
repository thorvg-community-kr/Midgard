// A load put down on the ground (`ground-loads.ts`: a follower dropping what it carries to fight, a fallen tree child's
// load, Odin's own felling) lands with a tiny thump of the ground it lands on (`groundThump`). Read from the engine's
// loads: a new one, or one that grew where it lies, at the time it was put down. A band dropping its loads at once is
// a few thumps a frame, not all of them.
import type { Town } from '../../engine/src/town';
import { groundThump } from './footfall-dust';
import type { WorldRendererState } from './world-renderer-state';

const known = new WeakMap<WorldRendererState, { town: Town; since: Map<number, number> }>();
/** Thumps every load put down since the last frame. */
export function groundLoadThumps(s: WorldRendererState, town: Town): void {
  const loads = town.behaviour.loads;
  let mark = known.get(s);
  const fresh = !mark || mark.town !== town;
  if (!mark || fresh) known.set(s, (mark = { town, since: new Map() }));
  if (!loads.length && !mark.since.size) return;
  const live = new Set<number>();
  for (const load of loads) {
    live.add(load.id);
    const was = mark.since.get(load.id);
    if (was === load.since) continue;
    mark.since.set(load.id, load.since);
    if (!fresh) groundThump(s, town, load.at, (load.id * 2246822519 + Math.round(load.since * 60)) >>> 0, load.since, 1.4, 6);
  }
  if (mark.since.size > live.size) for (const id of mark.since.keys()) if (!live.has(id)) mark.since.delete(id);
}
