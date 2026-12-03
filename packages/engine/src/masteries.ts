// Masteries: one card for each fighting kind that changes how it fights rather than adding to a number, offered once
// the kind is open and its strength has been chosen a few times (`odin-perks.ts`). The user asked on 2026-11-30 to
// "improve this game recursively to make it more fun"; by the tenth minute every card left was a little more of
// something, so a late build played as an early one did. What a mastery remembers (a warrior's last blow taken, a
// chilled enemy) is kept in memory only.
import type { Monster, Person } from './person';
import { hasPerk } from './odin-perks';
import { isTreeBorn } from './sprout-rules';
import type { TownState } from './town-state';
import { unitTypeOf, type UnitType } from './unit-types';
import { isMaulWarrior } from './kind-varieties';

export const masteryRules = {
  /** Times the kind's own strength row must be chosen before its mastery is offered. */
  after: 2,
  /** A warrior's shield turns the first blow of a fight: one struck after this many seconds without a blow. */
  freshFight: 6,
  /** A mage's bolt chills what it strikes: its pace is this share of its own for `chillSeconds`. */
  chill: 0.5,
  chillSeconds: 2,
  /** A maul warrior's blow (Crushing blows) puts off the next bite this many times as long and knocks back this many times as far. */
  stun: 2,
  push: 2,
};
/** The kinds with a mastery, and the maul warrior's Crushing blows, whose row keeps the breaker's id so an older save's
 * choice of it still counts. */
export type MasteredKind = Exclude<UnitType, 'worker'> | 'maul';
export const masteryId = (type: MasteredKind): string => 'units:master-' + (type === 'maul' ? 'breaker' : type);
/** Whether `p` is a tree child of `type` (a maul warrior for `maul`) whose mastery Odin has chosen. */
export const mastered = (town: TownState, p: Person, type: MasteredKind): boolean =>
  isTreeBorn(p) && (type === 'maul' ? isMaulWarrior(p) : unitTypeOf(p) === type) && hasPerk(town, masteryId(type));

/** When each mastered warrior last took a blow. */
const struckAt = new WeakMap<Person, number>();
/** A mastered warrior with its shield up turns the first blow of each fight. Call once for every blow it takes. */
export function turnsFirstBlow(town: TownState, p: Person): boolean {
  if (!mastered(town, p, 'warrior')) return false;
  const last = struckAt.get(p) ?? -Infinity;
  struckAt.set(p, town.time);
  return town.time - last > masteryRules.freshFight;
}

/** Until when each chilled enemy walks slower, and the share of its pace it keeps meanwhile. */
const chilledUntil = new WeakMap<Monster, { until: number; pace: number }>();
/**
 * Chills `m`: a deeper chill takes the place of a lighter one, and the same or a lighter one lasts the longer. With
 * `deepen`, a chill on one already chilled goes `deepen` deeper than the deeper of the two, never below `floor` (an ice
 * mage's icicles, `kind-varieties.ts`).
 */
export function chill(town: TownState, m: Monster, pace = masteryRules.chill, seconds = masteryRules.chillSeconds, deepen = 0, floor = pace): void {
  const was = chilledUntil.get(m), until = town.time + seconds;
  if (!was || was.until <= town.time) chilledUntil.set(m, { until, pace });
  else {
    was.pace = Math.min(was.pace, deepen > 0 ? Math.max(floor, Math.min(was.pace, pace) - deepen) : pace);
    was.until = Math.max(was.until, until);
  }
}
/** The share of its pace an enemy keeps: less while it is chilled. */
export const chillPace = (town: TownState, m: Monster): number => {
  const was = chilledUntil.get(m);
  return was && was.until > town.time ? was.pace : 1;
};
