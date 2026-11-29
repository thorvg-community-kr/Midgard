// What the player reads for the creatures of Ymir's thought and for the place where the thought itself lingers.
import { MonsterRank } from './combat-events';
import { gateCenter } from './gate-progression';
import { sealable } from './gate-seals';
import { distance, type Point } from './geometry';
import type { Monster } from './person';
import type { TownState } from './town-state';
import { DungeonKind, type Dungeon } from './world-types';

export const lastPlaceName = "Ymir's Thought";
interface Places {
  dungeons(): readonly Dungeon[];
  camp(): Point;
}
/** The farthest place from the founding shore, the last of the campaign (the end of `gateOrder`). */
export function lastPlace(map: Places): number {
  const order = map.dungeons().flatMap((site, index) => (sealable(site) ? [{ index, gap: distance(gateCenter(site), map.camp()) }] : []));
  return order.sort((a, b) => a.gap - b.gap || a.index - b.index).at(-1)?.index ?? -1;
}
/** The last place is the thought itself; its saved name is kept and only what is shown changes. */
export function placeNameOn(map: Places, gate: number): string {
  const site = map.dungeons()[gate];
  return !site ? '' : lastPlace(map) === gate ? lastPlaceName : site.name;
}
export const placeName = (town: TownState, gate: number): string => placeNameOn(town.world, gate);
export function thoughtName(sites: readonly Dungeon[], beast: Monster): string {
  if (beast.giant()) return 'Giant';
  if (beast.rank === MonsterRank.Guardian) return 'Fragment of Ymir';
  if (beast.rank === MonsterRank.Den) return 'Nest';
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
