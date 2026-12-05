// The gust of a giant's cry on the trees (`giant-cry.ts`; the user, 2026-12-06: "if there are trees, a wind effect in
// the direction straight out from the centre of the cry"). The cry's wave runs out over the ground at the engine's pace;
// each tree it reaches bends away from the giant, holds bent while the roar lasts and springs back with a damped sway.
// Only the tree's own transform changes (the wind's shear, `swayTrees`), so nothing is rebuilt.
import { cryRules } from '../../engine/src/giant-cry';
import { distance, project, type Point } from '../../engine/src/geometry';
import type { WorldRendererState } from './world-renderer-state';

export const gustRules = {
  /** Tiles past the wave's rim a tree still feels it. */
  margin: 2,
  /** The lean at the giant's feet and at the rim of its reach (shear of the crown). */
  bend: [0.42, 0.16] as const,
  /** Seconds to bend once the front reaches it, and how long it holds after the roar. */
  rise: 0.1,
  after: 0.25,
  /** The spring back: its decay a second and its turns a second (radians). */
  decay: 3.2,
  ring: 11,
  /** Trees bent at once by all cries. */
  most: 60,
} as const;

interface Gust { at: Point; from: number }
interface GustState { now: number; gusts: Gust[] }
const states = new WeakMap<WorldRendererState, GustState>();

/** A cry let out at `at` (tiles) on the town's clock `from`. */
export function noteGust(s: WorldRendererState, at: Point, from: number): void {
  const st = states.get(s);
  if (st) st.gusts.push({ at: { ...at }, from });
  else states.set(s, { now: from, gusts: [{ at: { ...at }, from }] });
}
/** Keep the clock and let go of spent gusts; true while any still moves a tree. */
export function tickGusts(s: WorldRendererState, now: number): boolean {
  const st = states.get(s);
  if (!st) return false;
  st.now = now;
  const end = (cryRules.wave.radius + gustRules.margin) / cryRules.wave.speed + cryRules.hold + gustRules.after + 1.6;
  st.gusts = st.gusts.filter((g) => now - g.from < end && now >= g.from - 1);
  return st.gusts.length > 0;
}
export const gustsActive = (s: WorldRendererState): boolean => (states.get(s)?.gusts.length ?? 0) > 0;

/** The extra shear (positive leans right on the screen) and the crown's squash of a tree whose foot is at `foot` (tiles). */
export function gustOn(s: WorldRendererState, foot: Point): [number, number] | null {
  const st = states.get(s);
  if (!st) return null;
  const { speed, radius } = cryRules.wave, reach = radius + gustRules.margin;
  let k = 0, squash = 0, any = false;
  for (const g of st.gusts) {
    const d = distance(foot, g.at);
    if (d > reach) continue;
    const t = st.now - g.from - d / speed;
    if (t <= 0) continue;
    const holdEnd = cryRules.hold + gustRules.after - d / speed;
    let e: number;
    if (t < gustRules.rise) e = t / gustRules.rise;
    else if (t < Math.max(gustRules.rise, holdEnd)) e = 1;
    else {
      const u = t - Math.max(gustRules.rise, holdEnd);
      e = Math.exp(-gustRules.decay * u) * Math.cos(gustRules.ring * u);
      if (u > 1.6) continue;
    }
    const a = project(g.at.x, g.at.y), b = project(foot.x, foot.y), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1,
      size = gustRules.bend[0] + (gustRules.bend[1] - gustRules.bend[0]) * Math.min(1, d / reach);
    k += size * e * (dx / len);
    squash += 0.1 * size * e * Math.abs(dy / len);
    any = true;
  }
  return any ? [k, squash] : null;
}
export const gustMost = gustRules.most;
