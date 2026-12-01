// The World Tree stands in the sea off the founding shore, too tall for its crown to be seen. It is what the game
// defends, in story and in place. The user wrote on 2026-11-30, "The World Tree's health does not need to be shown.":
// it has no health and its leaves count nothing. Its great branch stands in full leaf from the first frame.
import type { TownState } from './town-state';
import { point, type Point } from './geometry';
import type { WorldMap } from './world-map';
import { browFoot, browOf } from './brow-shape';

/** The sprays of the branch's full crown. */
export const boughSprays = 8;

export interface BoughGrowth {
  /** The one leaf that hangs from the low limb over the water. */
  leaf: boolean;
  /** Broad sprays of gold, 0 to `boughSprays`. */
  sprays: number;
}
/** The branch's leaves: all of them, always. They are no meter of anything. */
export function boughGrowth(_town?: TownState): BoughGrowth {
  return { leaf: true, sprays: boughSprays };
}
/**
 * Where the World Tree's great branch surges up out of the sea: in the deep tarn behind the old anchorage
 * (`map.mere()`), the dark round water off the founding shore, toward its near side so that the first views of the
 * shore hold where it rises, with half the tarn's reach of water left before the beach. Derived from the map.
 */
export function worldTreeFoot(map: WorldMap): Point | null {
  // Within Ymir's brow the branch rises from the deep cove off the shore at the lower right (`brow-shape.ts`).
  const brow = browOf(map);
  if (brow) return browFoot(brow);
  const mere = map.mere();
  if (!mere) return null;
  const toward = mere.along * 0.48 * Math.SQRT1_2;
  return point(mere.center.x + toward, mere.center.y + toward);
}
