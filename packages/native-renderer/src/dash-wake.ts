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
import { hash01 } from '../../engine/src/numeric';
import type { RecipeName } from './particles/particle-recipes';
import type { WorldRendererState } from './world-renderer-state';

export const dashWakeRules = {
  /** Width in pixels at zoom 1, as a share of the dasher's height, and its least and most. */
  width: 0.55,
  least: 4,
  most: 46,
  /** Under this many tiles a dash leaves no wake (only its bursts). */
  shortest: 0.6,
  /** Dashes kept for the footfall and the lane, seconds past their end. */
  linger: 0.4,
  /** A boss's scuffs: how many gouges, their length as shares of the lane, the lane's half width in tiles at a
   * dasher 80 pixels tall, and a gouge's width as a share of the wake's. */
  scuffs: [3, 4] as const,
  scuffLength: [0.14, 0.3] as const,
  scuffHalf: 0.45,
  scuffWidth: 0.19,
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
export function dashWake(s: WorldRendererState, town: Town, d: Dash & { tall: number; seed: number; scuff?: boolean }): void {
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
  if (d.scuff) scuffs(s, town, d, ground);
}
/** A few patches of bare earth scraped along a boss's lane, staggered along it and across it, each laid once the body has
 * passed its far end, lying a few seconds. */
function scuffs(s: WorldRendererState, town: Town, d: Dash & { tall: number; seed: number }, ground: string): void {
  const r = dashWakeRules, vx = d.to.x - d.from.x, vy = d.to.y - d.from.y, length = Math.hypot(vx, vy),
    ux = vx / length, uy = vy / length, scale = Math.max(0.6, Math.min(1.6, d.tall / 80)),
    n = r.scuffs[0] + Math.floor(hash01(d.seed, 0, 0x5c0f) * (r.scuffs[1] - r.scuffs[0] + 1)),
    wide = Math.max(r.least, Math.min(r.most, d.tall * r.width)) * r.scuffWidth;
  for (let i = 0; i < n; i++) {
    const h = (k: number) => hash01(d.seed, i, k, 0x5c0f),
      share = r.scuffLength[0] + (r.scuffLength[1] - r.scuffLength[0]) * h(1),
      begin = Math.min(1 - share, (i + 0.15 + 0.7 * h(2)) / n * (1 - share) * 1.15),
      lane = (i % 2 ? 1 : -1) * (0.25 + 0.75 * h(3)),
      side = lane * r.scuffHalf * scale,
      p0 = { x: d.from.x + vx * begin - uy * side, y: d.from.y + vy * begin + ux * side },
      p1 = { x: p0.x + vx * share, y: p0.y + vy * share },
      a = project(p0.x, p0.y), b = project(p1.x, p1.y), long = Math.hypot(b.x - a.x, b.y - a.y),
      width = wide * (0.8 + 0.4 * h(4));
    burstAt(s, town, `dash-scuff-${ground}` as RecipeName, {
      foot: { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }, seed: d.seed + i * 13,
      at: d.start + (d.end - d.start) * Math.min(1, begin + share + 0.08), angle: Math.atan2(b.y - a.y, b.x - a.x),
      change: { size: long, aspect: Math.min(0.6, width / Math.max(1, long)) },
    });
  }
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
