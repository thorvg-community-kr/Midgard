import type { Point } from './geometry';
import { browOf, browReach } from './brow-shape';

/**
 * How far the living shore runs from the starting point, in tiles: along the shore and from the sea inland to the
 * foot of the ridges that shelter it. The living shore is the play area (`play-area.ts`): the user wrote on
 * 2026-11-30, "The green part now is the starting area: let work happen only in this zone."
 */
export const shoreSpan = { along: 19, inland: 15 };
/** Where a point lies in the living shore's shape: 0 at its middle, 1 on its rim, more beyond. */
export function shoreReach(camp: Point, x: number, y: number): number {
  const dx = x - camp.x, dy = y - camp.y;
  const along = (dx - dy) * .7071, inland = (dx + dy) * .7071;
  const channel = inland - 2.8 * Math.sin(along * .22) + 1.6 * Math.sin(dx * .32 + dy * .51);
  return Math.hypot(along / shoreSpan.along, channel / shoreSpan.inland);
}
/**
 * The two lines of the green, in `shoreLife`'s own measure, for everyone who asks what is inside it (`home-leash.ts`
 * for a tree child's ground, `play-area.ts` for the play area's rim): `edge` is where the green the player sees
 * begins, the lowest of the land painter's bands of living ground (`regionalGround` in `terrain-painter.ts`: 0.07,
 * 0.32, 0.59); `inside` is where ground is green enough to be gone after, stood on and played on.
 */
export const greenRules = { edge: 0.07, inside: 0.32 };
/**
 * Living grass follows two folds of ground along the founding shore: 1 where the land lives, 0 where it is wild.
 * It lives right up to its rim and gives way to the browned wild land over about a tile there.
 */
export function shoreLife(camp: Point, x: number, y: number): number {
  return Math.max(0, Math.min(1, (1.06 - shoreReach(camp, x, y)) * 9));
}
/**
 * Where the firs of the founding shore are green: the old heart of the shore, as the map grew its trees before the
 * living ground was widened to the play area. The trees are kept as they were ("Keep the map for now"): green firs
 * at hand, russet firs toward the rim and beyond, so both styles of tree child are to be had inside the play area.
 */
export function groveLife(camp: Point, x: number, y: number): number {
  const dx = x - camp.x, dy = y - camp.y;
  const along = (dx - dy) * .7071, inland = (dx + dy) * .7071;
  const channel = inland - 2.8 * Math.sin(along * .22) + 1.6 * Math.sin(dx * .32 + dy * .51);
  const reach = Math.hypot(along / 17, channel / 10);
  return Math.max(0, Math.min(1, (1.08 - reach) * 2.8));
}
/**
 * Where a point lies in the living shore of a map: inside Ymir's brow where the map has been laid out with it (the
 * `arena` experiment, `brow-shape.ts`), else the shore round its starting point.
 */
export function shoreReachOf(map: { camp?(): Point }, x: number, y: number): number {
  const brow = browOf(map);
  return brow ? browReach(brow, x, y) : map.camp ? shoreReach(map.camp(), x, y) : Infinity;
}
/** How alive the land is at a point of a map (`shoreLife`), by its own shape. */
export function shoreLifeOf(map: { camp?(): Point }, x: number, y: number): number {
  return Math.max(0, Math.min(1, (1.06 - shoreReachOf(map, x, y)) * 9));
}
