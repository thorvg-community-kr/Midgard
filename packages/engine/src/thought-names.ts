// What the player reads for the creatures of Ymir's thought and for the place where the thought itself lingers.
import { MonsterRank } from './combat-events';
import { isChampion } from './monster-ranks';
import { placeOrder, type PlaceMap } from './place-order';
import type { Monster } from './person';
import type { TownState } from './town-state';
import { DungeonKind, type Dungeon } from './world-types';

export const lastPlaceName = "Ymir's Thought";
/** The place in the snowy mountains, the last of the campaign (the end of `gateOrder`). */
export const lastPlace = (map: PlaceMap): number => placeOrder(map).at(-1) ?? -1;
/** The last place is the thought itself; its saved name is kept and only what is shown changes. */
export function placeNameOn(map: PlaceMap, gate: number): string {
  const site = map.dungeons()[gate];
  return !site ? '' : lastPlace(map) === gate ? lastPlaceName : site.name;
}
export const placeName = (town: TownState, gate: number): string => placeNameOn(town.world, gate);
export function thoughtName(sites: readonly Dungeon[], beast: Monster): string {
  if (beast.giant()) return 'Giant';
  // A boss of the wide giant's figure (`boss-raids.ts`) is the Rime giant.
  if (beast.rank === MonsterRank.Guardian) return sites[beast.lair]?.kind === DungeonKind.GiantHall && beast.raider ? 'Rime giant' : 'Fragment of Ymir';
  if (beast.rank === MonsterRank.Den) return 'Nest';
  // The champion of an elite group (`elite-groups.ts`), whatever kind it is of.
  if (isChampion(beast)) return 'Champion of the thought';
  // The one of the family that fights from range, whatever place it comes from.
  if (beast.rank === MonsterRank.Spitter) return 'Rime spitter';
  switch (sites[beast.lair]?.kind) {
    case DungeonKind.Cave:
      return 'Rime hound';
    case DungeonKind.Crypt:
      return 'Rime dead';
    case DungeonKind.Portal:
    case DungeonKind.Return:
      return 'Rime flitter';
    default:
      return 'Rime creeper';
  }
}
