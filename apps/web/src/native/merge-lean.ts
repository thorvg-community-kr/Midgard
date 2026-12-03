// The view goes to a merge as it folds and comes back to Odin (the user, 2026-12-03: "every time a merge happens, focus
// the camera on it, then back to Odin"): added to the follow's aim like a boss's fall (`boss-fall-moment.ts`), on the
// world's clock from the merge's own time, nothing saved. A rise (`riseUp`) draws nothing in and is not gone to; with
// reduced motion the view stays on Odin.
import { project, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { recentMerges } from '../../../../packages/engine/src/sprout-merge';
import type { GameAppState } from './game-app-state';

export const mergeLeanRules = {
  /** Seconds after the fold: in by `in`, held, and back to Odin between `out[0]` and `out[1]`. */
  in: 0.45,
  out: [1.7, 2.6] as const,
  /** The most it leans, as a share of half the view's shorter side. */
  most: 0.7,
};
const ease = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
/** Where the follow leans toward the newest merge, in world pixels from Odin's own aim. */
export function mergeLean(app: GameAppState): Point {
  if (app.theme.reducedMotion) return { x: 0, y: 0 };
  const town = app.town,
    odin = odinOf(town),
    r = mergeLeanRules,
    merge = [...recentMerges(town)].reverse().find((m) => m.absorbed.length > 0 && town.time - m.at < r.out[1]),
    keeper = merge && town.person(merge.keeper);
  if (!merge || !keeper || !odin) return { x: 0, y: 0 };
  const t = town.time - merge.at,
    k = ease(t / r.in) * (1 - ease((t - r.out[0]) / (r.out[1] - r.out[0]))),
    from = project(odin.position.x, odin.position.y),
    to = project(keeper.position.x, keeper.position.y),
    most = (r.most * Math.min(app.viewWidth, app.viewHeight)) / 2 / app.camera.zoom;
  let x = to.x - from.x,
    y = to.y - from.y;
  const length = Math.hypot(x, y);
  if (length > most) {
    x *= most / length;
    y *= most / length;
  }
  return { x: x * k, y: y * k };
}
