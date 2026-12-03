import type { Person } from './person';

// One charge of Gjallarhorn per ally. The same factor applies to damage and displacement from a hit.
const wards = new WeakMap<Person, number>();
const guardedShare = 0.55;

export const hornGuarded = (p: Person, now: number): boolean => (wards.get(p) ?? -Infinity) > now;

export function giveHornGuard(p: Person, until: number): void {
  wards.set(p, until);
}

/** A blocked blow and lingering ground harm leave the ward for the next direct hit. */
export function spendHornGuard(p: Person, now: number): number {
  const until = wards.get(p);
  if (until === undefined) return 1;
  wards.delete(p);
  return until > now ? guardedShare : 1;
}
