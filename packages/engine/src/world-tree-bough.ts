// The World Tree stands in the sea off the founding shore, too tall for its crown to be seen. Its great low boughs
// are the land's own meter of the long goal: their leaves are told from what is already saved; nothing of it is
// saved.
import { sealProgress } from './gate-seals';
import { firstSproutDeed } from './odin-identity';
import type { TownState } from './town-state';
import { point, type Point } from './geometry';
import type { WorldMap } from './world-map';

/** The sprays of a full crown; a map with another count of places spreads its purifications over them. */
export const boughSprays = 8;
export const boughLeafNotice = 'A leaf opens on the World Tree.';

export interface BoughGrowth {
  /** The one hanging leaf of the first people. */
  leaf: boolean;
  /** Broad sprays of gold, 0 to `boughSprays`; all of them is the crown of a game won. */
  sprays: number;
}
/** Sprays for `sealed` of `total` places: every one counts on the standard map, the last completes the crown. */
export function spraysFor(sealed: number, total: number): number {
  if (total <= 0 || sealed <= 0) return 0;
  if (sealed >= total) return boughSprays;
  return Math.min(boughSprays - 1, Math.max(1, Math.floor((sealed * boughSprays) / total)));
}
export function boughGrowth(town: TownState): BoughGrowth {
  const { sealed, total } = sealProgress(town);
  return { leaf: town.told.includes(firstSproutDeed), sprays: spraysFor(sealed, total) };
}
/** Tells the player when the purification that made it `sealed` of `total` opened a spray. */
export function noteSpray(town: TownState & { notify(text: string): void }, sealed: number, total: number): void {
  if (spraysFor(sealed, total) > spraysFor(sealed - 1, total)) town.notify(boughLeafNotice);
}
/**
 * Where the World Tree's great branch surges up out of the sea: in the deep tarn behind the old anchorage
 * (`map.mere()`), the dark round water off the founding shore, toward its near side so that the first views of the
 * shore hold where it rises, with half the tarn's reach of water left before the beach. Derived from the map.
 */
export function worldTreeFoot(map: WorldMap): Point | null {
  const mere = map.mere();
  if (!mere) return null;
  const toward = mere.along * 0.48 * Math.SQRT1_2;
  return point(mere.center.x + toward, mere.center.y + toward);
}
