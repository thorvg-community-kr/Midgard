import { isSeat, Structure } from './building-catalog';
import { isPlayerBuilding, isPlayerResident } from './faction';
import { isTreeBorn } from './sprout-rules';
import { gateSealed, sealable } from './gate-seals';
import { distance, point, type Point } from './geometry';
import { placeOrder, placeRules, placeTiers } from './place-order';
import { besieged, siegeRaids } from './raid-progression';
import type { Building } from './town-models';
import type { TownState } from './town-state';
import type { Dungeon } from './world-types';

export const gateCenter = (site: Dungeon): Point => point(site.origin.x + 1, site.origin.y + 1);

/** The original open byte was 1 for a visited gate. Its low bits also distinguish a first raid still owed.
 * The upper bits reserve each wing of tonight's wave so sealing a source cancels it even across a save. */
const awaitingRaid = 2;
export function gateActive(town: TownState, gate: number): boolean {
  const site = town.world.dungeons()[gate];
  return !!site && sealable(site) && town.sieges[gate]?.health !== 0 && !gateSealed(town, gate) && (town.opened(gate) ||
    (town.depth[gate] ?? 0) > 0 || town.realmGate === gate ||
    town.parties.some(party => party.dungeon === gate && party.members.length > 0));
}

/** A place that has woken and sent nobody yet: a night raid still owed, or, besieged, its stream not begun. */
export const awaitsFirstRaid = (town: TownState, gate: number): boolean => !!(town.open[gate] & awaitingRaid);
/** Its first raiders have left: the place sends like any other from now on. */
export function firstRaidSent(town: TownState, gate: number): void {
  town.open[gate] = (town.open[gate] & ~awaitingRaid) | 1;
}

/** The places in the game, first to last: the first, the two of the second tier, the last (`placeOrder`). */
export const gateOrder = (town: TownState): number[] => placeOrder(town.world);
export function updateGateOpenings(town: TownState): void {
  const sites = town.world.dungeons();
  if (!sites.some((site, i) => sealable(site) && !town.opened(i) && !gateSealed(town, i))) return;
  const owned = town.placed.filter(b => isPlayerBuilding(b) && b.built()), siege = besieged(town);
  // Besieged, the nearest place wakes with the first tree child, camp or none; a game with residents waits for its camp.
  if (siege ? !town.folk.some(isTreeBorn) : !owned.some(b => isSeat(b.kind))) return;
  const residents = siege ? [] : town.folk.filter(isPlayerResident), gates = gateOrder(town);
  const sealed = gates.filter(gate => gateSealed(town, gate)).length;
  // Besieged, the first place wakes at once; the two of the second tier together when it is purified or some days
  // in, and the last when both of them are purified or later in days, so the invasion ends only with the last.
  const tiers = placeTiers(town.world), below = (tier: number) => gates.every(gate => (tiers[gate] ?? 0) >= tier || gateSealed(town, gate));
  const met = siege ? gates.map(gate => {
    const tier = tiers[gate] ?? 0;
    return town.days >= placeRules.tierDays[tier] * siegeRaids.daysBetweenPlaces || below(tier);
  }) : [
    true,
    residents.length >= 4 && owned.some(b => b.kind === Structure.Weaponsmith),
    residents.some(p => p.level >= 4) && gates.some(gate => (town.depth[gate] ?? 0) > 0),
    residents.length >= 6 && owned.some(b => b.kind === Structure.Guild || b.kind === Structure.GuildHall),
  ];
  gates.forEach((gate, rank) => {
    if (town.opened(gate) || gateSealed(town, gate)) return;
    // Preserve progress and parties from saves predating milestone-based entry.
    if (gateActive(town, gate)) town.open[gate] = 1;
    else if (met[rank] ?? (sealed >= rank - 3)) {
      town.open[gate] = awaitingRaid;
      town.notify(`${sites[gate].name} has opened`);
      ++town.changes;
    }
  });
}

export function nearestRaidSeat(town: TownState, origin: Point): Building | null {
  let nearest: Building | null = null, best = Infinity;
  for (const seat of town.placed) {
    if (!isSeat(seat.kind) || !isPlayerBuilding(seat) || !seat.built()) continue;
    const gap = distance(origin, seat.center);
    if (!nearest || gap < best || (gap === best && seat.id < nearest.id)) {
      nearest = seat;
      best = gap;
    }
  }
  return nearest;
}
/** The first camp and what it grows into: the oldest seat the player holds. */
export function foundingSeat(town: TownState): Building | null {
  let first: Building | null = null;
  for (const seat of town.placed)
    if (isSeat(seat.kind) && isPlayerBuilding(seat) && seat.built() && (!first || seat.id < first.id)) first = seat;
  return first;
}
/** Besieged, the founding seat can be brought down; every other seat keeps a last tenth of its strength. */
export const canFall = (town: TownState, seat: Building): boolean =>
  isSeat(seat.kind) && besieged(town) && foundingSeat(town) === seat;
/** The founding seat has fallen to a raid: the besieged game is lost. */
export function seatFallen(town: TownState): boolean {
  if (!besieged(town)) return false;
  const seat = foundingSeat(town);
  return !!seat && seat.health <= 0;
}
export function raidSeat(town: TownState, gate: number): Building | null {
  const site = town.world.dungeons()[gate];
  return site ? nearestRaidSeat(town, gateCenter(site)) : null;
}
export function inRaidedVillage(town: TownState, b: Building, seat: Building | null): boolean {
  if (!seat || !isPlayerBuilding(b)) return false;
  if (isSeat(b.kind)) return b === seat;
  return (b.village >= 0 ? b.village : nearestRaidSeat(town, b.center)?.id) === seat.id;
}
