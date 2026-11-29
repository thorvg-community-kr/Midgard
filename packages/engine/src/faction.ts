import { Activity, Role, type Person } from './person';
import type { Building } from './town-models';

export const playerFaction = 0;
type Affiliation = { faction?: number };

export function belongsToFaction(item: Affiliation, faction = playerFaction): boolean {
  return (item.faction ?? playerFaction) === faction;
}
export function sameFaction(a: Affiliation, b: Affiliation): boolean {
  return (a.faction ?? playerFaction) === (b.faction ?? playerFaction);
}
export function livingResident(
  p: Person | null | undefined, faction: number,
): p is Person & { role: Role.Resident } {
  return (
    !!p &&
    p.role === Role.Resident &&
    (p.health > 0 || (p.downedAt >= 0 && p.health > -0.5)) &&
    p.activity !== Activity.Leaving &&
    belongsToFaction(p, faction)
  );
}
export function isPlayerResident(
  p: Person | null | undefined,
): p is Person & { role: Role.Resident; faction: 0 } {
  return livingResident(p, playerFaction);
}
export function canControl(
  p: Person | null | undefined,
  faction = playerFaction,
): p is Person & { role: Role.Resident; stressRecovery: false } {
  return (
    !!p &&
    p.role === Role.Resident &&
    p.health > 0 &&
    p.downedAt < 0 &&
    belongsToFaction(p, faction) &&
    p.activity !== Activity.Leaving
  );
}
export function isPlayerBuilding(b: Building | null | undefined): b is Building & { faction: 0 } {
  return !!b && belongsToFaction(b);
}
export function buildingControlReason(b: Building | null | undefined): string {
  if (!b) return 'This building is unavailable.';
  return belongsToFaction(b) ? '' : 'This building belongs to a neutral settlement.';
}
