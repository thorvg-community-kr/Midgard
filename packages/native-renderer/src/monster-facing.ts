// Which way a monster is drawn: toward what it strikes while it fights, else the way it clearly walks.
import { distance, point, tileHalfHeight, tileHalfWidth, type Point } from '../../engine/src/geometry';

/** A figure turns to a new side only when the way it faces has this much of its length across the screen. */
export const turnShare = 0.3;
/** Tiles a frame below which a monster with no path is pushed, not walking: a shove never turns it. */
export const walkFloor = 0.006;
/** Tiles a frame from which a body with no path that is moved is drawn stepping, so the crowd never glides footless. */
export const stepFloor = 0.0015;
/** A target this near the vertical line through the figure keeps the side it faces. */
const aimFloor = 2 / tileHalfWidth;

/**
 * The side (-1 or 1) a figure facing `facing` is drawn after looking `ahead` (in tiles): it turns only when `ahead`
 * points clearly to the other side of the screen, so that a step that runs up or down the screen, or wobbles across
 * its vertical, never mirrors the figure. A rule for any walking figure, not only monsters.
 */
export function turnToward(facing: number, ahead: Point, share = turnShare): number {
  const sx = (ahead.x - ahead.y) * tileHalfWidth,
    sy = (ahead.x + ahead.y) * tileHalfHeight,
    length = Math.hypot(sx, sy);
  if (length < 1e-6) return facing;
  return sx * facing < -share * length ? -facing : facing;
}

export interface MonsterFacing {
  facing: number;
  /** Where it stood the frame before; null, or off the map (x below 0), before its first frame. */
  last: Point | null;
}
export interface MonsterMotion {
  position: Point;
  path: readonly Point[];
  swingAt: number;
  ready: number;
  swingHeading?: Point;
  windupUntil: number;
}

/**
 * The monster's drawn side this frame, and whether it walks. While it strikes or stands against someone (`aim`, the
 * one it is planted against, or the wall it wrecks) it faces them, however the crowd jostles it; a shove with no
 * path is not a walk and turns nothing. Updates `state`.
 */
export function monsterFacing(state: MonsterFacing, beast: MonsterMotion, clock: number, aim: Point | null,
  stroke?: Point): { facing: number; walking: boolean } {
  const last = state.last,
    moved = last && last.x >= 0 ? point(beast.position.x - last.x, beast.position.y - last.y) : point(),
    period = beast.swingAt >= 0 ? Math.max(0.2, beast.ready - beast.swingAt) : 0,
    striking = beast.swingAt >= 0 && clock - beast.swingAt < period,
    target = stroke ?? (striking && beast.swingHeading ? beast.swingHeading : aim ? point(aim.x - beast.position.x, aim.y - beast.position.y) : null),
    // The first waypoint can lie a hair away: then the one after it tells the way.
    next = beast.path.find((at) => distance(at, beast.position) > 0.05),
    shift = Math.hypot(moved.x, moved.y),
    // Jostled in a crowd it sidesteps with its legs moving (the user, 2026-12-02: "the crowd moves too much as if
    // sliding"); only a clear walk turns it.
    walking = !!next || (!target && shift > stepFloor),
    turning = !!next || (!target && shift > walkFloor);
  state.last = { ...beast.position };
  if (target) {
    if (Math.abs(target.x - target.y) > aimFloor) state.facing = target.x - target.y < 0 ? -1 : 1;
  } else if (turning) state.facing = turnToward(state.facing, next ? point(next.x - beast.position.x, next.y - beast.position.y) : moved);
  return { facing: state.facing, walking };
}
