// A dash's dust as one streamlined form (the user, 2026-12-06: the skeleton king's charge left "small, small dust
// clouds" densely along its mark): one long wake of the ground's own dust along the way actually dashed, thin where
// the dash began and swelling toward the body, its length growing with the dash and its width with the dasher's size,
// parting and thinning away in flat steps once it arrives. While a dash runs, the dasher's own footfall dust and the
// small clouds of what it wrecks on its lane are folded into the wake (`dashing`, `onDashLane`).
import { project } from '../../engine/src/geometry';
import type { Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { cloudTonesAt } from './footfall-dust';
import { burstAt } from './particles/particle-emitters';
import type { RecipeName } from './particles/particle-recipes';
import type { WorldRendererState } from './world-renderer-state';

export const dashWakeRules = {
  /** Width in pixels at zoom 1, as a share of the dasher's height, and its least and most. */
  width: 0.42,
  least: 4,
  most: 34,
  /** Under this many tiles a dash leaves no wake (only its bursts). */
  shortest: 0.6,
  /** Dashes kept for the footfall and the lane, seconds past their end. */
  linger: 0.4,
  /** Tiles off a dash's line within which a wrecked thing's small cloud is folded into the wake. */
  lane: 1.2,
};
interface Dash { id: number; from: Point; to: Point; start: number; end: number }
const dashes = new WeakMap<WorldRendererState, Dash[]>();
const keep = (s: WorldRendererState, now: number) => {
  const list = (dashes.get(s) ?? []).filter((d) => d.end + dashWakeRules.linger > now);
  dashes.set(s, list);
  return list;
};

/** A dash of creature `id` (−1 none) from `from` to `to` over `start`..`end` by a dasher `tall` pixels high. */
export function dashWake(s: WorldRendererState, town: Town, d: Dash & { tall: number; seed: number }): void {
  keep(s, town.clock()).push({ id: d.id, from: d.from, to: d.to, start: d.start, end: d.end });
  if (s.reducedMotion || Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) < dashWakeRules.shortest) return;
  const a = project(d.from.x, d.from.y), b = project(d.to.x, d.to.y),
    r = dashWakeRules,
    width = Math.max(r.least, Math.min(r.most, d.tall * r.width)),
    ground = cloudTonesAt(s, town, { x: (d.from.x + d.to.x) / 2, y: (d.from.y + d.to.y) / 2 })[0];
  burstAt(s, town, `dash-wake-${ground}` as RecipeName, {
    foot: d.from, visibleFrom: { x: (d.from.x + d.to.x) / 2, y: (d.from.y + d.to.y) / 2 }, seed: d.seed, at: d.start,
    flight: { x: a.x, y: a.y, vx: b.x - a.x, vy: b.y - a.y, arc: Math.max(0.05, d.end - d.start) },
    change: { size: width, life: d.end - d.start + 0.8 },
  });
}
/** True while creature `id` dashes (its footfall dust is the wake's). */
export function dashing(s: WorldRendererState, id: number, now: number): boolean {
  return (dashes.get(s) ?? []).some((d) => d.id === id && now >= d.start - 0.05 && now <= d.end + 0.1);
}
/** True when `at` lies on the lane of a dash running about `when` (a wrecked thing's dust is the wake's). */
export function onDashLane(s: WorldRendererState, at: Point, when: number): boolean {
  return (dashes.get(s) ?? []).some((d) => {
    if (when < d.start - 0.2 || when > d.end + dashWakeRules.linger) return false;
    const vx = d.to.x - d.from.x, vy = d.to.y - d.from.y, l2 = vx * vx + vy * vy || 1,
      u = Math.max(0, Math.min(1, ((at.x - d.from.x) * vx + (at.y - d.from.y) * vy) / l2));
    return Math.hypot(at.x - d.from.x - vx * u, at.y - d.from.y - vy * u) <= dashWakeRules.lane;
  });
}
