import { Race, Role, type Person } from './person';
import type { TownState } from './town-state';

export const firstPeopleDeed = 'odin-first-people';
/** Told once Odin has given the first tree life. */
export const firstSproutDeed = 'odin-first-sprout';
export const odinPast = 'The Allfather';
/** Odin is known by his past; a save from the time he was a visiting god knows him as the first, a guest. */
export const isOdin = (p: Person | null | undefined): boolean =>
  !!p && (p.past === odinPast || (p.id === 0 && p.role === Role.Guest && p.race === Race.God && p.name === 'Odin'));
/** The playable god works with the village but uses no resident place. */
export const countsAsResident = (p: Person): boolean => p.role === Role.Resident && !isOdin(p);
export function odinOf(town: Pick<TownState, 'folk'> | undefined): Person | null {
  const first = town?.folk?.[0];
  return isOdin(first) ? first! : (town?.folk?.find(isOdin) ?? null);
}
