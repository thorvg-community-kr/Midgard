// The land is seen at a slant (a tile is twice as wide on screen as it is high), so a walk of one pace in the world
// goes half as fast up and down the screen as across it. The user, 2026-11-29: "The movement speed up, down, left
// and right seems different". Odin and the band that follows him go as fast on screen whichever way they go: their
// pace in the world is multiplied by this for the way they go, so that on screen they keep the speed of a walk across.
import { tileHalfHeight, tileHalfWidth, type Point } from './geometry';

const across = Math.SQRT2 * tileHalfWidth;
/** How many times its pace a walker goes in the world in direction `way` (any length) to keep its screen speed. */
export function screenPace(way: Point): number {
  const length = Math.sqrt(way.x * way.x + way.y * way.y);
  if (length < 1e-9) return 1;
  const sx = (way.x - way.y) * tileHalfWidth,
    sy = (way.x + way.y) * tileHalfHeight;
  return (across * length) / Math.sqrt(sx * sx + sy * sy);
}
