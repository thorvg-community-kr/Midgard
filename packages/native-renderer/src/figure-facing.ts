// Which way a small figure faces (the tree children and Odin), by the movement owner's rule: while it walks it turns
// toward the next point of its path, and only when that point lies clearly to the other side of the screen; standing,
// a shove from the crowd never turns it; working or fighting it faces what it works on or strikes, and never turns
// while a stroke is in the air.
import { distance, point, type Point } from '../../engine/src/geometry';
import { turnToward } from './monster-facing';

export interface Facing {
  /** -1 left, 1 right. */
  side: number;
}
export const newFacing = (side = 1): Facing => ({ side });
export const facingRules = {
  /** A target this near (world pixels sideways on screen) to the vertical through the figure keeps the side it faces. */
  aim: 2,
  /** Tiles moved in a frame above which the figure faces the way it went rather than the next point of its path. */
  went: 0.003,
};

/** The way a figure walks along `path` from `at` (tiles), or null: the first waypoint can lie a hair away, then the next tells. */
export function wayAlong(at: Point, path: readonly Point[]): Point | null {
  const next = path.find((p) => distance(p, at) > 0.05);
  return next ? point(next.x - at.x, next.y - at.y) : null;
}

/**
 * Turns `f` for this frame and returns its side. `way` is the way it walks (tiles, null standing: for a steered
 * follower toward where its place is by now); `aim`, when it works on or strikes something, is that thing's sideways
 * offset on screen (world pixels, 0 for none); `locked` holds the side while a stroke is in the air.
 */
export function walkerFacing(f: Facing, way: Point | null, aim: number, locked: boolean): number {
  if (locked) return f.side;
  if (Math.abs(aim) > facingRules.aim) return (f.side = aim < 0 ? -1 : 1);
  if (way) f.side = turnToward(f.side, way);
  return f.side;
}

const odinFacings = new WeakMap<object, Facing>();
/** Odin's figure (`world-people.ts`) by the same rule: `way` the way he walks, `aim` what he works on or strikes. */
export function odinFacing(figure: { facing: number }, way: Point | null, aim: number, locked: boolean): number {
  let f = odinFacings.get(figure);
  if (!f) odinFacings.set(figure, (f = newFacing(figure.facing || 1)));
  return walkerFacing(f, way, aim, locked);
}
