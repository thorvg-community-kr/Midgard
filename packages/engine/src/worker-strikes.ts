// Workers fight only when struck. The user, 2026-11-30: "Let the workers just work until they themselves take damage.
// Going out to attack so much does not seem good." So a worker at the base (the worker kind, not following Odin, not
// posted) takes up no foe it merely recognises and answers no defence: it works on, whatever stands near it or tears at
// a building beside it. Once a monster's blow falls on it (blocked by a shield or not), it strikes back at that monster
// with what it holds until the monster is dead or gone, or has not struck it for a while. Not saved.
import type { Monster, Person } from './person';
import { isSprout } from './sprouts';
import { isFighterType } from './unit-types';
import type { TownState } from './town-state';

export const workerStrikeRules = {
  /** Seconds after the last blow on it within which a worker keeps striking back at who struck it. */
  forget: 4,
};
interface Struck {
  by: number;
  at: number;
}
const struck = new WeakMap<TownState, Map<number, Struck>>();
/** True for a worker at the base: the worker kind, not of the band and not holding a posted line. */
export const baseWorker = (town: TownState, p: Person): boolean =>
  isSprout(p) && !isFighterType(p) && !town.band.has(p.id) && !p.holding;
/** A monster's blow fell on `p` (`monsterBite`). */
export function noteStruck(town: TownState, p: Person, by: Monster): void {
  if (!isSprout(p)) return;
  let map = struck.get(town);
  if (!map) struck.set(town, (map = new Map()));
  map.set(p.id, { by: by.id, at: town.time });
  if (map.size > 64) for (const [id, last] of map) if (town.time - last.at > workerStrikeRules.forget) map.delete(id);
}
/** The monster a worker strikes back at: the last that struck it, while that was lately; else -1. */
export function strikerOf(town: TownState, p: Person): number {
  const map = struck.get(town),
    last = map?.get(p.id);
  if (!last) return -1;
  if (town.time - last.at > workerStrikeRules.forget) {
    map!.delete(p.id);
    return -1;
  }
  return last.by;
}
