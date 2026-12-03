// Danger marks on the ground: a boss's slam, its cones, arcs and lines, Surtr's line of fire. Every telegraph that fills
// (`CombatCue.Telegraph` with a duration, `TownState.emit`, or `noteMark` from a boss's pattern, `boss-patterns.ts`) is
// kept here until it strikes. A tree child standing in one steps out of it, as Odin's player does, and goes back to
// what it was about (its place in the line) once the mark has struck: the user's known flaw, "tree children cannot
// step out of a mark", with the placed standing half a tile apart, so that one slam covered half a line. A mark is a
// shape (`MarkShape`): a round, a sector (a cone, a wedge or a sweep's arc) or a band (a line); what is inside it is
// decided here alone (`insideShape`), for the strike and for stepping out alike. Transient: nothing is saved, a load
// forgets the marks.
import { distance, point, type Point } from './geometry';
import { hash01 } from './numeric';
import { Activity, type Person } from './person';
// A swing plays to its end (`swinging` in `swing.ts`, not imported: this module is read by `town-state.ts`).
const swinging = (p: Person, now: number): boolean => !!p.swing && now < p.swing.end - 1e-6;

/** A mark's shape on the ground, in tiles. `tag` ties a pattern's mark to its strike for the picture. */
export type MarkShape =
  | { kind: 'round'; at: Point; radius: number; tag?: number }
  /** From `at` toward `facing` (radians), between `inner` and `radius`, `half` radians either side. */
  | { kind: 'sector'; at: Point; facing: number; radius: number; inner: number; half: number; tag?: number }
  /** A straight band `half` tiles either side of the segment from `from` to `to`, square at its ends. */
  | { kind: 'band'; from: Point; to: Point; half: number; tag?: number };
export const round = (at: Point, radius: number): MarkShape => ({ kind: 'round', at: { ...at }, radius });
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** True when `p` is inside `shape`, `pad` tiles of grace added round it. */
export function insideShape(shape: MarkShape, p: Point, pad = 0): boolean {
  if (shape.kind === 'round') return distance(shape.at, p) <= shape.radius + pad;
  if (shape.kind === 'sector') {
    const d = distance(shape.at, p);
    if (d > shape.radius + pad || d < shape.inner - pad) return false;
    if (d < 1e-6) return shape.inner <= pad;
    const off = Math.abs(wrap(Math.atan2(p.y - shape.at.y, p.x - shape.at.x) - shape.facing));
    // Past the edge by an angle, measured as the distance across to it.
    return off <= shape.half || (off < Math.PI / 2 + shape.half && Math.sin(off - shape.half) * d <= pad);
  }
  const ax = shape.to.x - shape.from.x, ay = shape.to.y - shape.from.y, len = Math.hypot(ax, ay) || 1e-6,
    ux = ax / len, uy = ay / len, rx = p.x - shape.from.x, ry = p.y - shape.from.y,
    along = rx * ux + ry * uy, across = Math.abs(-rx * uy + ry * ux);
  return along >= -pad && along <= len + pad && across <= shape.half + pad;
}
/** A point to stand on the middle of a shape: its round's middle, a sector's middle of reach, a band's middle. */
export function shapeMiddle(shape: MarkShape): Point {
  if (shape.kind === 'round') return { ...shape.at };
  if (shape.kind === 'sector') {
    const r = (shape.inner + shape.radius) / 2;
    return point(shape.at.x + Math.cos(shape.facing) * r, shape.at.y + Math.sin(shape.facing) * r);
  }
  return point((shape.from.x + shape.to.x) / 2, (shape.from.y + shape.to.y) / 2);
}
/** The radius of a round about `shapeMiddle` that holds the whole shape: what studies and older readers take it as. */
export function shapeReach(shape: MarkShape): number {
  if (shape.kind === 'round') return shape.radius;
  if (shape.kind === 'band') return distance(shape.from, shape.to) / 2 + shape.half;
  const m = shapeMiddle(shape);
  return Math.max(distance(m, shape.at), (shape.radius - shape.inner) / 2 + shape.radius * Math.sin(Math.min(shape.half, Math.PI / 2)));
}
/** The near ways out of `shape` from `p`, each `clear` tiles past its edge, the nearest first. */
export function waysOut(shape: MarkShape, p: Point, clear: number, id = 0): Point[] {
  const ways: Point[] = [];
  if (shape.kind === 'round') {
    const gap = distance(shape.at, p),
      a = gap > 0.05 ? Math.atan2(p.y - shape.at.y, p.x - shape.at.x) : (id * 2.39996) % (Math.PI * 2),
      r = shape.radius + clear;
    ways.push(point(shape.at.x + Math.cos(a) * r, shape.at.y + Math.sin(a) * r));
  } else if (shape.kind === 'sector') {
    const d = Math.max(0.05, distance(shape.at, p)),
      a = d > 0.05 ? Math.atan2(p.y - shape.at.y, p.x - shape.at.x) : shape.facing + ((id % 2) * 2 - 1) * 0.3;
    // Out past its reach, aside past either edge, or back behind where it starts.
    const r = shape.radius + clear;
    ways.push(point(shape.at.x + Math.cos(a) * r, shape.at.y + Math.sin(a) * r));
    for (const side of [-1, 1]) {
      const edge = shape.facing + side * shape.half, n = edge + side * Math.PI / 2,
        along = Math.max(0.3, d * Math.cos(Math.min(Math.PI / 2, Math.abs(wrap(a - edge)))));
      ways.push(point(shape.at.x + Math.cos(edge) * along + Math.cos(n) * clear, shape.at.y + Math.sin(edge) * along + Math.sin(n) * clear));
    }
    if (shape.half < Math.PI * 0.75)
      ways.push(point(shape.at.x - Math.cos(shape.facing) * (clear + Math.max(0, -shape.inner)), shape.at.y - Math.sin(shape.facing) * (clear + Math.max(0, -shape.inner))));
  } else {
    const ax = shape.to.x - shape.from.x, ay = shape.to.y - shape.from.y, len = Math.hypot(ax, ay) || 1e-6,
      ux = ax / len, uy = ay / len, rx = p.x - shape.from.x, ry = p.y - shape.from.y,
      along = rx * ux + ry * uy, across = -rx * uy + ry * ux,
      side = Math.abs(across) > 0.02 ? Math.sign(across) : (id % 2) * 2 - 1;
    // Aside to the near edge first, then to the far one, then off either end.
    for (const s of [side, -side]) {
      const k = s * (shape.half + clear);
      ways.push(point(shape.from.x + ux * along - uy * k, shape.from.y + uy * along + ux * k));
    }
    ways.push(point(shape.from.x - ux * clear - uy * across, shape.from.y - uy * clear + ux * across));
    ways.push(point(shape.to.x + ux * clear - uy * across, shape.to.y + uy * clear + ux * across));
  }
  return ways.sort((a, b) => distance(a, p) - distance(b, p));
}

export interface DangerMark {
  shape: MarkShape;
  /** When it was laid and when it strikes. */
  at: number;
  until: number;
  /** Its number among the town's marks, for each unit's reaction to it. */
  n: number;
  /** The strike has landed and left a hazard on the ground. */
  lingering?: boolean;
}
/** How a tree child minds a mark (the user, 2026-12-03: "add units dodging out of the warning ranges"). It steps `clear`
 * tiles past the edge, at the run's pace (`runHurry`), breaking off a swing or a stroke; it sees the mark only after a
 * reaction of `react` seconds and `reactMore` more by `hash01` of the seed, its id and the mark, so the slow and the
 * hemmed in are still caught; and one outside within `wary` of a live mark's edge stands for the last `holdFor` seconds
 * before it strikes, so its fight or its work does not walk it back in (burning ground that lingers holds nobody). `step` false (and `wary`, `react`, `reactMore` 0, `cut` and `run` false) let
 * the studies measure the older ways. */
export const markRules = { clear: 0.45, step: true, wary: 0.6, holdFor: 1.2, react: 0.15, reactMore: 0.4, cut: true, run: true };
const marks = new WeakMap<object, DangerMark[]>(), counts = new WeakMap<object, number>();
/** A telegraph of `shape` was laid: kept until `until`. */
export function noteMark(town: object, shape: MarkShape, until: number, lingering = false): void {
  if (shape.kind === 'round' && shape.radius <= 0) return;
  const list = marks.get(town) ?? [], n = (counts.get(town) ?? 0) + 1;
  counts.set(town, n);
  list.push({ shape, at: (town as { time?: number }).time ?? 0, until, n, ...(lingering ? { lingering } : {}) });
  marks.set(town, list);
}
/** The marks still filling at `now`, the struck ones let go. */
export function liveMarks(town: object, now: number): readonly DangerMark[] {
  const list = marks.get(town);
  if (!list?.length) return [];
  const live = list.filter((m) => m.until > now);
  if (live.length !== list.length) marks.set(town, live);
  return live;
}
interface MarkTown {
  time: number;
  world: { seed(): number };
  grid: { nearestWalkable(at: Point): Point; walkable(at: Point): boolean };
  walkTo(p: Person, to: Point): boolean;
}
/** Where each tree child stepping out of a mark is going, and the mark it leaves. */
const outOf = new WeakMap<Person, { mark: DangerMark; goal: Point }>();
/** True once `p` has seen `mark`: its reaction is over. */
const seen = (town: MarkTown, p: Person, mark: DangerMark): boolean =>
  town.time - mark.at >= markRules.react + markRules.reactMore * hash01(town.world.seed(), p.id, mark.n, 0xd0d6);
/** The live mark `p` stands in and has seen, if any: what breaks off its swing or its stroke (`town-tick.ts`). */
export function markToFlee(town: MarkTown, p: Person): DangerMark | null {
  if (!markRules.step || !markRules.cut || p.inside || p.health <= 0 || p.downedAt >= 0) return null;
  for (const m of liveMarks(town, town.time)) if (insideShape(m.shape, p.position, 0.1) && seen(town, p, m)) return m;
  return null;
}
/** True while `p` steps out of a mark: it runs (`sprout-run.ts`). */
export const fleeingMark = (p: Person): boolean => markRules.run && outOf.has(p);
/**
 * One tick of a tree child under a filling mark: once it has seen it, it breaks off what it was about and runs the
 * nearest way out of the mark that lies in no other live mark (by its id where it stands on the middle itself). One just
 * outside a live mark's edge stands until it strikes. True while it does either, so the tick does nothing else with it.
 * Once the mark has struck it is let be, and its own state takes it back (a placed unit to its place).
 */
export function stepOutOfMark(town: MarkTown, p: Person): boolean {
  if (!markRules.step || p.inside || p.health <= 0 || p.downedAt >= 0) return false;
  const live = liveMarks(town, town.time),
    mark = live.find((m) => insideShape(m.shape, p.position, 0.1) && seen(town, p, m)),
    kept = outOf.get(p);
  // On its way out it goes on to the spot it chose, past the edge.
  if (kept && p.moving() && live.includes(kept.mark) && (!mark || mark === kept.mark)) return true;
  if (!mark) {
    outOf.delete(p);
    // About to walk in: it stands where it is until the mark has struck.
    if (markRules.wary > 0 && !live.some((m) => insideShape(m.shape, p.position, 0.1)) &&
      live.some((m) => m.until - town.time <= markRules.holdFor && insideShape(m.shape, p.position, markRules.wary) && seen(town, p, m))) {
      if (swinging(p, town.time)) return false;
      if (p.moving()) {
        p.path = [];
        p.activity = Activity.Idle;
      }
      return true;
    }
    return false;
  }
  if (swinging(p, town.time)) return true;
  const ways = waysOut(mark.shape, p.position, markRules.clear, p.id),
    free = ways.find((w) => town.grid.walkable(w) && !live.some((m) => insideShape(m.shape, w, 0.05))),
    goal = town.grid.nearestWalkable(free ?? ways[0]);
  p.foe = -1;
  p.ordered = p.aggressive = false;
  if (!town.walkTo(p, goal)) return false;
  p.activity = Activity.Moving;
  outOf.set(p, { mark, goal });
  return true;
}
