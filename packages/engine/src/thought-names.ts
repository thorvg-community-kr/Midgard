// What the player reads for the creatures of Ymir's thought and for the place where the thought itself lingers.
import { MonsterRank } from './combat-events';
import { isChampion } from './monster-ranks';
import { placeOrder, type PlaceMap } from './place-order';
import type { Monster } from './person';
import type { TownState } from './town-state';
import { DungeonKind, type Dungeon } from './world-types';
import { Family, FoeArms, FoeBody, foeLook, stepBossWords } from './campaign-steps';
import { bossNumber, isBoss, isRimeGiant } from './boss-raids';

export const lastPlaceName = "Ymir's Remnant";
/** The place in the snowy mountains, the last of the campaign (the end of `gateOrder`). */
export const lastPlace = (map: PlaceMap): number => placeOrder(map).at(-1) ?? -1;
/** The last place is the thought itself; its saved name is kept and only what is shown changes. */
export function placeNameOn(map: PlaceMap, gate: number): string {
  const site = map.dungeons()[gate];
  return !site ? '' : lastPlace(map) === gate ? lastPlaceName : site.name;
}
export const placeName = (town: TownState, gate: number): string => placeNameOn(town.world, gate);
/** The names of the campaign's new families (`campaign-steps.ts`), by body; an archer has its own. */
// Built at the first call: an import cycle may load this module before `campaign-steps.ts`.
let familyNames: Partial<Record<Family, Partial<Record<FoeBody, string>> & { archer: string }>> | undefined;
const namesOf = () => (familyNames ??= {
  [Family.Frost]: { [FoeBody.Wolf]: 'Frost wolf', [FoeBody.Soldier]: 'Skeleton soldier', [FoeBody.Giant]: 'Frost giant', archer: 'Skeleton archer' },
  [Family.Fire]: { [FoeBody.Wolf]: 'Fire wolf', [FoeBody.Soldier]: 'Fire giant soldier', [FoeBody.Giant]: 'Fire giant', archer: 'Fire giant archer' },
});
/** What the player reads for a raider; with `town`, the campaign's families have their own names. */
export function thoughtName(sites: readonly Dungeon[], beast: Monster, town?: TownState): string {
  if (town && beast.raider) {
    const boss = isBoss(beast) ? stepBossWords(bossNumber(beast)) : undefined;
    if (boss) return boss[0];
    const look = foeLook(town, beast), names = namesOf()[look.family];
    if (look.family === Family.Frost && look.body === FoeBody.Giant && look.arms === FoeArms.Bow) return 'Frost giant archer';
    if (names) return look.arms === FoeArms.Bow ? names.archer : (names[look.body] ?? names.archer);
  }
  // A boss of the wide giant's figure (`boss-raids.ts`) is the Rime giant.
  if (beast.rank === MonsterRank.Guardian) return isRimeGiant(beast) ? 'Rime giant' : 'Fragment of Ymir';
  if (beast.rank === MonsterRank.Den) return 'Nest';
  // The champion of an elite group (`elite-groups.ts`), whatever kind it is of.
  if (isChampion(beast)) return 'Champion of the remnant';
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
