// Raiders run in from where they come out (the user, 2026-12-05: "I'd like the enemies to have a Run too: when they
// first come out, they come running."), until they first meet Odin's side. Kept in memory only: a loaded raider walks.
import { MonsterRank } from './combat-events';
import { distance } from './geometry';
import type { Monster, Person } from './person';
import { siegeRaids } from './raid-progression';

const until = new WeakMap<Monster, number>();
/** A raider but a boss sets out running at `now`. */
export function setOutRunning(beast: Monster, now: number): void {
  if (beast.rank !== MonsterRank.Guardian) until.set(beast, now + siegeRaids.rushMost);
}
/** Whether `beast` still runs in: true for the picture's run clip. */
export const rushing = (beast: Monster): boolean => until.has(beast);
/** Once a tick before it moves: its pace now, ending the run once one of `near` is close, it is struck or time is up. */
export function rushPace(beast: Monster, now: number, near: readonly Person[]): number {
  const end = until.get(beast);
  if (end === undefined) return 1;
  if (now >= end || beast.health < beast.vigor || near.some((p) => distance(p.position, beast.position) <= siegeRaids.rushNear)) {
    until.delete(beast);
    return 1;
  }
  return siegeRaids.rush;
}
