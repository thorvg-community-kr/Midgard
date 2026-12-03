// Who a skald's song heartens, and how much, until when (`skald-song.ts`). A leaf module: the swing and the blow read
// it. Kept in memory only.
import type { Person } from './person';

interface Heart {
  clock: { time: number };
  until: number;
  quick: number;
  blow: number;
}
const hearts = new WeakMap<Person, Heart>();
/** Heartens `p` until `until` on `clock`'s time; a stronger song takes the place of a weaker, the same lasts longer. */
export function hearten(clock: { time: number }, p: Person, until: number, quick: number, blow: number): void {
  const was = hearts.get(p);
  if (!was || was.until <= clock.time || quick > was.quick) hearts.set(p, { clock, until, quick, blow });
  else was.until = Math.max(was.until, until);
}
const live = (p: Person): Heart | null => {
  const h = hearts.get(p);
  return h && h.until > h.clock.time ? h : null;
};
/** Its blows come this many times as often while a song heartens it. */
export const heartQuick = (p: Person): number => live(p)?.quick ?? 1;
/** Its blows strike this many times as hard while a song heartens it. */
export const heartBlow = (p: Person): number => live(p)?.blow ?? 1;
export const heartened = (p: Person): boolean => live(p) !== null;
