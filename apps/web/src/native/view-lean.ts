// The view leans toward what lies beyond the play area as Odin nears its rim, so the player sees that the world is
// wider than the ground he may walk. The user wrote on 2026-11-30, "But the part above, over Yggdrasil, must be in
// view so that the player gets the impression 'ah, it is wider'." Strongest on the shore by the World Tree, where
// the view leans straight up over the tree; at the one way in it leans out along it, toward the land beyond.
// The lean is a smooth field of where Odin stands, a share of the view's own half size, so the follow's one eased
// position carries it: nothing jumps as it begins or ends, and Odin stays where he is on screen as the view zooms.
import { distance, project, type Point } from '../../../../packages/engine/src/geometry';
import type { PlayArea } from '../../../../packages/engine/src/play-area';

export const leanRules = {
  /** Within this many tiles of the shore or of the way in's gate the lean is whole; from `far` it is nothing. */
  near: 2.5,
  far: 9,
  /** On the shore by the World Tree: straight up, this share of half the view's height. */
  tree: 0.45,
  /** At the way in: out along it, this share of half the view (across by its width, up and down by its height). */
  entry: 0.3,
  /** The lean together never passes this share of half the view. */
  most: 0.5,
};
const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};
/** How much of a lean toward a spot of the rim Odin at `at` takes: whole near it, easing to nothing far from it. */
const nearness = (at: Point, spot: Point, far = leanRules.far): number =>
  smooth((far - distance(at, spot)) / (far - leanRules.near));
/**
 * Where the view leans with Odin at `at`, in world pixels from where it would aim, for a view whose half size in world
 * pixels is `half` (half the screen over the zoom).
 */
export function viewLean(area: PlayArea, at: Point, half: { w: number; h: number }): Point {
  let x = 0,
    y = area.lift ? -area.lift : 0;
  if (area.shore) {
    const k = leanRules.tree * nearness(at, area.shore, area.treeReach), toward = area.lean ?? { x: 0, y: -1 };
    x += k * toward.x;
    y += k * toward.y;
  }
  // Only the one way the horde comes in by: the others bring nobody.
  const entry = area.entries[area.way], weight = entry ? nearness(at, entry.gate) : 0;
  if (weight) {
    const from = project(entry.gate.x, entry.gate.y),
      to = project(entry.mouth.x, entry.mouth.y),
      length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length) {
      x += (leanRules.entry * weight * (to.x - from.x)) / length;
      y += (leanRules.entry * weight * (to.y - from.y)) / length;
    }
  }
  const size = Math.hypot(x, y),
    keep = size > leanRules.most ? leanRules.most / size : 1;
  return { x: x * keep * half.w, y: y * keep * half.h };
}
