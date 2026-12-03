import type { Person } from './person';

// One charge of Gjallarhorn per ally. The same factor applies to damage and displacement from a hit.
const wards = new WeakMap<Person, number>();
const guardedShare = 0.55;
// A mage's rune ward (`mage-spells.ts`): one charge, until a time, letting through only its share of the next blow.
const runes = new WeakMap<Person, { until: number; share: number }>();

export const hornGuarded = (p: Person, now: number): boolean => (wards.get(p) ?? -Infinity) > now;

export function giveHornGuard(p: Person, until: number): void {
  wards.set(p, until);
}
/** Whether `p` holds a rune ward now, for the picture and the caster's choice. */
export const runeWarded = (p: Person, now: number): boolean => (runes.get(p)?.until ?? -Infinity) > now;
export function giveRuneWard(p: Person, until: number, share: number): void {
  runes.set(p, { until, share });
}

/** A blocked blow and lingering ground harm leave the ward for the next direct hit. A rune ward is spent with it. */
export function spendHornGuard(p: Person, now: number): number {
  const until = wards.get(p), rune = runes.get(p);
  let share = 1;
  if (rune) {
    runes.delete(p);
    if (rune.until > now) share = rune.share;
  }
  if (until === undefined) return share;
  wards.delete(p);
  return until > now ? guardedShare * share : share;
}
