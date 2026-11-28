import type { Point } from './geometry';

/** Living grass follows two folds of ground along the founding shore: 1 where the land lives, 0 where it is wild. */
export function shoreLife(camp: Point, x: number, y: number): number {
  const dx = x - camp.x, dy = y - camp.y;
  const along = (dx - dy) * .7071, inland = (dx + dy) * .7071;
  const channel = inland - 2.8 * Math.sin(along * .22) + 1.6 * Math.sin(dx * .32 + dy * .51);
  const reach = Math.hypot(along / 17, channel / 10);
  return Math.max(0, Math.min(1, (1.08 - reach) * 2.8));
}
