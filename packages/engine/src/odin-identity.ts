import { Race, Role, type Person } from './person';
import type { TownState } from './town-state';

export const firstPeopleDeed = 'odin-first-people';
export const odinPast = 'The Allfather';
export function noteOdinInput(town: TownState): void {
  town.odinAutoIn = 1;
}
export function odinInputActive(town: TownState): boolean {
  return !!town.odinDirection || town.odinPointerHeld || town.odinAutoIn > 1e-9;
}
export const isOdin = (p: Person | null | undefined): boolean =>
  !!p &&
  p.id === 0 &&
  (p.past === odinPast || (p.role === Role.Guest && p.race === Race.God && p.name === 'Odin'));
/** The playable god works with the village but uses no resident place. */
export const countsAsResident = (p: Person): boolean => p.role === Role.Resident && !isOdin(p);
export function odinOf(town: TownState | undefined): Person | null {
  const first = town?.folk?.[0];
  return isOdin(first) ? first! : first?.id !== 0 ? (town?.folk?.find(isOdin) ?? null) : null;
}
