// A blow of Odin or a tree child is an area, not a target. The user, 2026-11-30: "Just make everything within the
// attack range get hit. Levelling up makes this attack range grow", "an attack → if that enemy dies to another attack
// → schedule that attack to land on another enemy", "a mage hits the enemies within its range, and an archer is a
// range too", "make it non-targeted ... spread the targeting out."
// At a swing's contact the blow takes every enemy inside its weapon's area, from where the striker stands and faces,
// each whole, up to the area's most; a shot takes them where it lands. Who stands where is asked of the buckets of
// `nearby-units.ts` only round the striker or the landing. Nothing here is saved.
import { combatItem, attackReach } from './equipment';
import { distance, type Point } from './geometry';
import { creaturesNear } from './nearby-units';
import { varietyOf, varietyRules } from './kind-varieties';
import { perkCount, perkRules } from './odin-perks';
import { isOdin } from './odin-identity';
import type { Monster, Person } from './person';
import { isTreeBorn, sproutTier, tierRules } from './sprout-rules';
import { StrikeKind } from './strike-kind';
import { shotsInFlight, swingRules } from './swing';
import type { TownState } from './town-state';

export type AreaShape = 'arc' | 'line' | 'round' | 'landing' | 'burst';
export interface BlowArea {
  shape: AreaShape;
  /** How the struck read and sound. */
  kind: StrikeKind;
  /** Tiles: an arc's radius and a line's length from the striker; a round's, a landing's or a burst's radius about
   * the struck point. */
  reach: number;
  /** An arc's half angle in radians, a line's half width in tiles. */
  half: number;
  /** Most enemies one blow hits, the first included. */
  most: number;
  /** The area's size against the weapon's own without choices: the picture's smear follows it. */
  spread: number;
}
/** Each weapon's area before Odin's choices widen it. Every enemy inside takes the whole blow. */
export const areaRules = {
  /** A sword sweeps an arc of 120 degrees in front, an axe 140. */
  sword: { half: (60 * Math.PI) / 180, most: 3 },
  axe: { half: (70 * Math.PI) / 180, most: 3 },
  /** Bare hands and work tools: a short arc of 90 degrees. */
  short: { half: (45 * Math.PI) / 180, most: 2 },
  /** A spear: a line out to its reach and this far past it, this wide either side. */
  spear: { half: 0.3, beyond: 0.35, most: 3 },
  /** Odin's thrust with Gungnir. */
  odin: { half: 0.32, beyond: 0.45, most: 4 },
  /** A club crushes round where it lands. */
  mace: { radius: 0.6, most: 4 },
  /** An arrow takes what stands where it lands. */
  bow: { radius: 0.45, most: 3 },
  /** A staff's bolt bursts; a lightning mage's strike takes only its mark, found within `strike` of where it falls. */
  staff: { radius: 0.9, most: 5, strike: 0.3 },
  /** Tiles from the spot a shot was going to within which it still finds an enemy when its mark has fallen. */
  catch: 0.5,
  /** The nearest enemies a bow or a staff weighs as its mark. */
  marks: 8,
};
/** Odin's and the tree children's blows are areas; anyone else's (an old save's residents) keeps its one target. */
export const areaBlows = (p: Person): boolean => isTreeBorn(p) || isOdin(p);
/** A bow or a staff: its blow is a shot. */
const shooting = (visual: string | null | undefined): boolean => visual === 'bow' || visual === 'staff';
/** An enemy a blow can take: a monster afoot, never an animal. */
export const catchable = (m: Monster): boolean => m.animal === null && m.health > 0;

/** `p`'s blow's area now, by what it holds and the choices Odin has made. */
export function blowArea(town: TownState, p: Person): BlowArea {
  const reach = attackReach(p) + swingRules.margin,
    // A merged unit's tier widens its blow as choices of its weapon's area would.
    count = (id: string) => perkCount(town, id) + tierRules.picks * (sproutTier(p) - 1);
  if (isOdin(p)) {
    const { half, beyond, most } = areaRules.odin;
    return { shape: 'line', kind: StrikeKind.Single, reach: reach + beyond, half, most, spread: 1 + (p.boost?.spear ?? 0) / reach };
  }
  const visual = combatItem(p)?.visual;
  switch (visual) {
    case 'sword':
    case 'axe': {
      const n = count('units:sweeps'), { half, most } = areaRules[visual];
      return { shape: 'arc', kind: StrikeKind.Cleave, reach: reach + n * perkRules.sweepReach, half: half + n * perkRules.sweepAngle, most: most + n,
        spread: 1 + (n * perkRules.sweepReach) / reach };
    }
    case 'spear': {
      const n = count('units:thrust'), { half, beyond, most } = areaRules.spear,
        length = reach + beyond;
      return { shape: 'line', kind: StrikeKind.Pierce, reach: length + n * perkRules.thrustLine, half, most: most + n, spread: 1 + (n * perkRules.thrustLine) / length };
    }
    case 'mace': {
      const n = count('units:sweeps'), { radius, most } = areaRules.mace;
      return { shape: 'round', kind: StrikeKind.Crush, reach: radius + n * perkRules.crushRadius, half: 0, most: most + n, spread: 1 + (n * perkRules.crushRadius) / radius };
    }
    case 'bow': {
      const n = count('units:arrows'), { radius, most } = areaRules.bow;
      return { shape: 'landing', kind: StrikeKind.Single, reach: radius + n * perkRules.landingRadius, half: 0, most: most + n, spread: 1 + (n * perkRules.landingRadius) / radius };
    }
    case 'staff': {
      const variety = varietyOf(town, p);
      // A lightning mage's strike does not burst: it takes its mark and leaps on (`kind-varieties.ts`, `strike`).
      if (variety === 'lightning') return { shape: 'burst', kind: StrikeKind.Splash, reach: areaRules.staff.strike, half: 0, most: 1, spread: 1 };
      const n = count('units:burst'), { most } = areaRules.staff,
        // An icicle's shatter is wider, a fireball's burst smaller (`kind-varieties.ts`).
        radius = areaRules.staff.radius * (variety === 'ice' ? varietyRules.ice.burst : variety === 'fire' ? varietyRules.fire.burst : 1);
      return { shape: 'burst', kind: StrikeKind.Splash, reach: radius + n * perkRules.burstRadius, half: 0, most: most + n, spread: 1 + (n * perkRules.burstRadius) / radius };
    }
    default: {
      const { half, most } = areaRules.short;
      return { shape: 'arc', kind: StrikeKind.Cleave, reach, half, most, spread: 1 };
    }
  }
}
/** Whether `m` stands inside `area` struck from `from` toward `at` (an arc or a line), or about `at` (the rest). */
export function inArea(area: BlowArea, from: Point, at: Point, m: Point): boolean {
  if (area.shape === 'round' || area.shape === 'landing' || area.shape === 'burst') return distance(at, m) <= area.reach;
  const wx = at.x - from.x, wy = at.y - from.y, way = Math.hypot(wx, wy) || 1,
    dx = m.x - from.x, dy = m.y - from.y,
    along = (dx * wx + dy * wy) / way;
  if (area.shape === 'line') return along >= 0 && along <= area.reach && Math.abs(dx * wy - dy * wx) / way <= area.half;
  const gap = Math.hypot(dx, dy);
  return gap <= area.reach && (gap < 0.05 || along / gap >= Math.cos(area.half));
}
/**
 * Every other enemy a blow on `first` takes: inside `area` struck from `from`, the nearest to `first` first, up to the
 * area's most. A blade, a haft or a club does not reach through a wall; a shot's landing and a burst do.
 */
export function areaTargets(town: TownState & { grid: { clear(a: Point, b: Point, reach: number, walk: boolean): boolean } },
  area: BlowArea, from: Point, first: Monster): Monster[] {
  if (area.most <= 1) return [];
  const at = first.position,
    around = area.shape === 'arc' || area.shape === 'line' ? from : at,
    out: { beast: Monster; gap: number }[] = [];
  for (const m of creaturesNear(town, around, area.reach)) {
    if (m === first || !catchable(m) || !inArea(area, from, at, m.position)) continue;
    if (area.shape !== 'landing' && area.shape !== 'burst' && !town.grid.clear(around, m.position, Infinity, true)) continue;
    out.push({ beast: m, gap: distance(m.position, at) });
  }
  return out
    .sort((a, b) => a.gap - b.gap || a.beast.id - b.beast.id)
    .slice(0, area.most - 1)
    .map((entry) => entry.beast);
}
/** The nearest enemy within `reach` of `at`, or null: where a blow whose first enemy fell or left lands instead. */
export function nearestCatchable(town: TownState, at: Point, reach: number): Monster | null {
  let best: Monster | null = null, gap = Infinity;
  for (const m of creaturesNear(town, at, reach)) {
    if (!catchable(m)) continue;
    const d = distance(m.position, at);
    if (d <= reach && (d < gap || (d === gap && best !== null && m.id < best.id))) {
      best = m;
      gap = d;
    }
  }
  return best;
}

// Shots spread over the crowd: a bow or a staff weighs the nearest enemies within its reach by how many its area
// would catch that no other shot is already flying at or being drawn for, so a dozen archers do not all loose at one
// that is about to fall anyway.
const marks = new WeakMap<TownState, { at: number; count: Map<number, number> }>();
/** Ids of the enemies shots fly at or bows and staffs are drawn at now, with how many. Gathered once a tick. */
function marked(town: TownState): Map<number, number> {
  let state = marks.get(town);
  if (state && state.at === town.time) return state.count;
  const count = new Map<number, number>(),
    add = (id: number) => count.set(id, (count.get(id) ?? 0) + 1);
  for (const shot of shotsInFlight(town)) add(shot.foe);
  for (const p of town.folk) if (p.swing && p.swing.ranged && p.swing.landed === null && p.swing.foe >= 0) add(p.swing.foe);
  marks.set(town, (state = { at: town.time, count }));
  return count;
}
/** How many enemies a shot's area about `m` would catch that are not marked by another. */
function unmarkedAbout(town: TownState, m: Monster, radius: number, count: Map<number, number>): number {
  let n = 0;
  for (const o of creaturesNear(town, m.position, radius)) if (catchable(o) && !count.has(o.id) && distance(o.position, m.position) <= radius) ++n;
  return n;
}
/**
 * The enemy `p` aims its blow at. A blade keeps `foe`. A bow or a staff takes, among the nearest enemies within
 * `reach`, the one whose area catches the most that no other shot is marked for, `foe` on a tie, then the nearer.
 * The choice is marked at once, so the next archer in the same tick sees it.
 */
export function aimAt(town: TownState, p: Person, foe: Monster, reach: number): Monster {
  if (!areaBlows(p) || !shooting(combatItem(p)?.visual)) return foe;
  const count = marked(town),
    radius = blowArea(town, p).reach,
    near: { m: Monster; gap: number }[] = [];
  for (const m of creaturesNear(town, p.position, reach)) {
    if (!catchable(m)) continue;
    const gap = distance(m.position, p.position);
    if (gap <= reach) near.push({ m, gap });
  }
  near.sort((a, b) => a.gap - b.gap || a.m.id - b.m.id);
  let best = foe, most = catchable(foe) ? unmarkedAbout(town, foe, radius, count) : -1;
  for (const { m } of near.slice(0, areaRules.marks)) {
    if (m === foe) continue;
    const n = unmarkedAbout(town, m, radius, count);
    if (n > most) {
      best = m;
      most = n;
    }
  }
  count.set(best.id, (count.get(best.id) ?? 0) + 1);
  return best;
}
