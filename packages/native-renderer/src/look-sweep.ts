// The season's look comes over the scenery a few rows a frame. The user wrote on 2026-12-01, of the frost's snow
// settling, "one hitch at the moment the snow settles (140 to 165 ms): optimise it." Every tenth of lying snow (and
// every step of autumn) once rebuilt every object of the map in one frame: buildings, lights, shadows and all the
// trees, peaks and rocks. Now only the look changes: the ground is tinted again and the rows of trees, peaks and
// rocks are drawn again in the new look within a budget a frame, the rows in view first from the top of the view
// down, so the snow comes down over the land in view in a fraction of a second; a row out of sight takes it as it comes near.
import type { Climate } from '../../engine/src/climate';
import type { WorldMap } from '../../engine/src/world-map';
import type { WorldRendererState } from './world-renderer-state';
import { viewRect } from './world-depth';
import { refreshTreeRow } from './world-objects';

export const lookSweepRules = {
  /** Milliseconds a frame spent drawing rows again; at least one row is drawn a frame. */
  budget: 3,
  /** Rows this share of the view beyond it on every side are drawn too, so a walk finds them done. */
  reach: 0.5,
};
/** Every row of scenery waits for the new look. */
export function beginLookSweep(s: WorldRendererState): void {
  for (let row = 0; row < s.rowTrees.length; row++) s.lookRows.add(row);
}
/** Draws waiting rows in the new look until the frame's budget is spent, from the top of the view down. A row out of
 * sight waits until it comes near the view: rebuilding the whole map at every step of the snow left so much behind
 * that a collection of 100 ms and more followed. */
export function sweepLook(s: WorldRendererState, map: WorldMap, climate: Readonly<Climate>): void {
  if (!s.lookRows.size) return;
  const seen = viewRect(s),
    reach = lookSweepRules.reach,
    view = { x: seen.x - seen.w * reach, y: seen.y - seen.h * reach, w: seen.w * (1 + 2 * reach), h: seen.h * (1 + 2 * reach) },
    near: number[] = [];
  for (const row of s.lookRows) {
    const b = s.treeBounds[row];
    // An empty row has nothing to draw: it takes the look at once.
    if (!b || b.w <= 0) s.lookRows.delete(row);
    else if (b.x < view.x + view.w && b.x + b.w > view.x && b.y < view.y + view.h && b.y + b.h > view.y) near.push(row);
  }
  near.sort((a, b) => a - b);
  const from = performance.now();
  for (const row of near) {
    refreshTreeRow(s, map, climate, row);
    s.lookRows.delete(row);
    if (performance.now() - from >= lookSweepRules.budget) return;
  }
}
