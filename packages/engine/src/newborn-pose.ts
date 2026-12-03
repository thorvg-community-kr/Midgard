// The first tree children of a game stand for their moment (the user, 2026-12-04, of the first giving's card: "When the
// worker comes out it immediately goes off to work, so the presentation is meaningless."). While the app's first-life
// moment runs (`first-life-moment.ts`) the children made after it was armed stand where they were born, at ease, and take
// up no work; when its card closes they are let go. A blow on one, the day's battle or its dawn, or the deadline lets
// them go too. The first merge's moment holds the one that stood up the same way (`holdOne`). Kept in memory only: a load
// never holds anyone.
import { dayPhase } from './battle-state';
import { Activity, type Person } from './person';
import { isSprout } from './sprouts';
import type { TownState } from './town-state';
import { strikerOf } from './worker-strikes';

interface Pose {
  /** Tree children with this id or a later one are held. */
  from: number;
  /** The town's clock past which nobody is held. */
  until: number;
  /** Let go early, by a blow on it. */
  freed: Set<number>;
  /** Only this tree child, of any id (the first merge's). */
  only?: number;
}
const poses = new WeakMap<TownState, Pose>();
/** Hold the tree children made from now on, until `seconds` of the town's clock from now (or until let go). */
export function holdNewborns(town: TownState, seconds: number): void {
  const pose = poses.get(town);
  if (pose) pose.until = town.time + seconds;
  else poses.set(town, { from: town.nextPerson, until: town.time + seconds, freed: new Set() });
}
/** Hold the tree child `id` alone, until `seconds` of the town's clock from now (or until let go). */
export function holdOne(town: TownState, id: number, seconds: number): void {
  const pose = poses.get(town);
  if (pose && pose.only === id) pose.until = town.time + seconds;
  else poses.set(town, { from: id, until: town.time + seconds, freed: new Set(), only: id });
}
/** Let every held tree child go. */
export function releaseNewborns(town: TownState): void {
  poses.delete(town);
}
/** Whether `p` stands for its moment now. */
export function newbornHeld(town: TownState, p: Person): boolean {
  const pose = poses.get(town);
  if (!pose || p.id < pose.from || (pose.only !== undefined && p.id !== pose.only) || !isSprout(p) || pose.freed.has(p.id)) return false;
  const phase = dayPhase(town);
  if (town.time > pose.until || phase === 'round' || phase === 'dusk' || phase === 'dawn') {
    poses.delete(town);
    return false;
  }
  if (p.health <= 0 || strikerOf(town, p) >= 0) {
    pose.freed.add(p.id);
    return false;
  }
  return true;
}
/** In the tick: a held tree child stands where it is, at ease, and does nothing else. True while it is held. */
export function standForMoment(town: TownState, p: Person): boolean {
  if (!newbornHeld(town, p)) return false;
  if (p.activity !== Activity.Idle && p.activity !== Activity.Fighting) p.activity = Activity.Idle;
  p.path = [];
  p.target = -1;
  p.until = town.time;
  return true;
}
