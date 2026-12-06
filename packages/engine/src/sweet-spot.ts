// A melee blow has a hit point, its sweet spot, and each enemy it takes is hurt by how near its body is to it (the user,
// 2026-12-05: "For melee weapons it would be good to have a hit point and have damage dealt in proportion to that
// point"). A sword's is the blade's upper third, an axe's its head at the end of its reach, a spear's and Gungnir's
// the tip, a club's the middle of where it lands, bare hands' just in front. Pure geometry, nothing saved.
import type { BlowArea } from './blow-area';
import { bodyOf } from './fight-reach';
import type { Point } from './geometry';
import type { Monster } from './person';

export type HitLand = 'clean' | 'solid' | 'glancing';
interface Spot {
  /** Where along the blow's way the hit point lies, as a share of the area's reach; -1 is the landing point itself. */
  at: number;
  /** Tiles of the body's gap from the hit point over which the blow falls from its best to its worst. */
  falloff: number;
  low: number;
  high: number;
}
/** Each melee shape's sweet spot; the pairs are set so that a fight's mean stays the blow's old strength. */
export const sweetSpotRules: Record<'sword' | 'axe' | 'spear' | 'odin' | 'mace' | 'short' | 'leap', Spot> & { clean: number; glancing: number } = {
  sword: { at: 0.75, falloff: 0.25, low: 0.55, high: 1.07 },
  axe: { at: 1, falloff: 0.3, low: 0.59, high: 1.15 },
  spear: { at: 0.5, falloff: 0.6, low: 0.65, high: 1.26 },
  odin: { at: 0.8, falloff: 0.9, low: 0.66, high: 1.28 },
  mace: { at: -1, falloff: 0.25, low: 0.58, high: 1.11 },
  short: { at: 0.85, falloff: 0.5, low: 0.6, high: 1.15 },
  leap: { at: -1, falloff: 0.6, low: 0.59, high: 1.14 },
  /** A share of the best at or above which a hit is clean, at or below which it glances. */
  clean: 0.8,
  glancing: 0.3,
};
export type SpotKind = keyof Omit<typeof sweetSpotRules, 'clean' | 'glancing'>;
/** The hit point of a blow of `area` struck from `from` toward `at`. */
export function hitPoint(spot: Spot, area: BlowArea, from: Point, at: Point): Point {
  if (spot.at < 0) return at;
  const wx = at.x - from.x, wy = at.y - from.y, way = Math.hypot(wx, wy) || 1;
  return { x: from.x + (wx / way) * area.reach * spot.at, y: from.y + (wy / way) * area.reach * spot.at };
}
/** How well `m` is struck, from 0 (the area's edge) to 1 (its body on the hit point). */
export function landing(spot: Spot, point: Point, m: Monster): number {
  const gap = Math.max(0, Math.hypot(m.position.x - point.x, m.position.y - point.y) - bodyOf(m)),
    t = Math.min(1, gap / spot.falloff);
  return 1 - t * t * (3 - 2 * t);
}
export const landMultiplier = (spot: Spot, q: number): number => spot.low + (spot.high - spot.low) * q;
export const landOf = (q: number): HitLand => (q >= sweetSpotRules.clean ? 'clean' : q <= sweetSpotRules.glancing ? 'glancing' : 'solid');
/** For the studies: every multiplier given, by shape, and how many of each landing. */
export const sweetSpotTally: Partial<Record<SpotKind, { sum: number; n: number; clean: number; solid: number; glancing: number }>> = {};
export function tallyLanding(kind: SpotKind, q: number): number {
  const spot = sweetSpotRules[kind], k = landMultiplier(spot, q), t = (sweetSpotTally[kind] ??= { sum: 0, n: 0, clean: 0, solid: 0, glancing: 0 });
  t.sum += k;
  t.n++;
  t[landOf(q)]++;
  return k;
}
