// How many particles there may be, and which give way. The rule, in the order it is applied:
// 1. Nothing is born out of sight (off the view or in the mist), and nothing out of view is drawn.
// 2. A recipe never has more than its own `cap` alive: a burst past it is cut short.
// 3. While the pool is more than `leanShare` full, a burst of the crowd's or a blow's priority keeps only its
//    recipe's `lean` count (its main masses, which every recipe lists first).
// 4. With the view drawn back (zoom under `wide`), a burst makes `wideCount` of its particles, `wideSize` larger.
// 5. When the pool is full, a new particle takes the place of the live one of the lowest priority below its own,
//    the one nearest its end; with none below it, the new one is dropped. Near Odin a particle counts one higher.
// So under load ambient smoke and leaves go first, then work's chips, then the crowd's chips, then blows; deaths
// and Odin's own skills last.
import { Priority } from './particle-recipe';

export const particleBudget = {
  /** Particles alive at once, whatever the size of the fight. */
  capacity: 2048,
  leanShare: 0.5,
  /** The view runs from about 2.46 (fourteen notches out, a tree child about 28 px tall) to 12. */
  wide: 3,
  wideCount: 0.6,
  wideSize: 1.15,
  /** Within this many tiles of Odin a particle counts one priority higher. */
  nearOdin: 8,
};
/** The priority a particle born at `distance` tiles from Odin is kept at. */
export const keptAt = (priority: Priority, distance: number): Priority =>
  distance <= particleBudget.nearOdin ? Math.min(Priority.Odin, priority + 1) : priority;
/** How many of a burst of `count` are made, given the view's zoom and how full the pool is. */
export function burstCount(count: number, lean: number | undefined, priority: Priority, zoom: number, load: number): number {
  let n = count;
  if (load > particleBudget.leanShare && priority <= Priority.Blow) n = Math.min(n, lean ?? Math.ceil(count / 2));
  if (zoom < particleBudget.wide && n > 1) n = Math.ceil(n * particleBudget.wideCount);
  return n;
}
