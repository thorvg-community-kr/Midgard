// The formation, drawn like a road. The user, 2026-12-01: "Let's just make it possible to draw a formation. If you draw a
// formation like building a road, the current units are divided in a suitable proportion and placed automatically.",
// "If they cannot be divided suitably, put them in from the middle. And if [the drawn formation] is too large for the
// number of units, calculate the ratio and place the units sparsely." and "When Odin creates units at that time ... that
// unit joins the formation at once (but not an algorithm that moves the current units too much: units already placed
// move as little as possible ...)". Then, on 2026-12-02: "I said to draw the formation the way I draw roads, so why is it
// tile-shaped.... And it is always cleared entirely, which is inconvenient: add an eraser icon so it erases per stroke.
// And when the user draws again, have the units move again to fit that formation." So a fighting kind's formation is
// a list of strokes (never workers: they work), each a smoothed line along the player's drag; its living units are
// spread along the strokes' whole length, evenly; more than the length holds stand in further rows beside the line,
// first one side and then the other. A stroke is erased whole. Each unit's place is a slot of the formation
// (`night-roles.ts`), held in the battle. The places are laid again when a kind's strokes change or its count changes
// out of the battle, by the smallest moves: every unit already placed takes the nearest of the new places, and a
// newcomer the free one nearest the middle. Nothing is saved: a load starts with no formation.
import { distance, point, type Point } from './geometry';
import { placedAt, setKindPlaces } from './night-roles';
import { inPlay } from './play-area';
import { isSprout } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';
import { unitTypeOf, type UnitType } from './unit-types';

export const paintRules = {
  /** Tiles between two places along a stroke, and between its rows beside it. */
  spacing: 0.5,
  /** Tiles between the points a stroke keeps of the drag, before it is smoothed. */
  sample: 0.3,
  /** Tiles from a stroke within which a press of the eraser takes it. */
  erase: 0.7,
};
/** The kinds a formation is drawn for. */
export const formationKinds: readonly UnitType[] = ['warrior', 'archer', 'mage', 'breaker'];
/** One stroke of a formation: its smoothed points, in tiles. */
export interface FormationStroke {
  id: number;
  kind: UnitType;
  points: Point[];
}
interface Paint {
  strokes: FormationStroke[];
  next: number;
}
const paints = new WeakMap<TownState, Paint>();
const paintOf = (town: TownState): Paint => {
  let paint = paints.get(town);
  if (!paint) paints.set(town, (paint = { strokes: [], next: 1 }));
  return paint;
};
/** Every stroke of every kind, in the order they were drawn. */
export const formationStrokes = (town: TownState): readonly FormationStroke[] => paints.get(town)?.strokes ?? [];
/** The strokes of each kind that has any. */
export function paintedKinds(town: TownState): ReadonlyMap<UnitType, readonly FormationStroke[]> {
  const map = new Map<UnitType, FormationStroke[]>();
  for (const stroke of formationStrokes(town)) map.set(stroke.kind, [...(map.get(stroke.kind) ?? []), stroke]);
  return map;
}
/** Ground a stroke may lie on: walkable ground of the play area. */
export const drawable = (town: Town, at: Point): boolean => inPlay(town.world, at) && town.grid.walkable(at);
/** A tile can be painted: its middle is ground a stroke may lie on (for the studies, which lay strokes through tiles). */
export function paintable(town: Town, cell: number): boolean {
  const map = town.world, x = cell % map.width(), y = Math.trunc(cell / map.width());
  return map.inside(x, y) && drawable(town, point(x + 0.5, y + 0.5));
}
/** A drag's points made a stroke's: spaced at `sample`, then smoothed twice (Chaikin), ends kept. */
export function smoothStroke(drag: readonly Point[]): Point[] {
  const kept: Point[] = [];
  for (const q of drag) if (!kept.length || distance(kept[kept.length - 1], q) >= paintRules.sample) kept.push({ ...q });
  if (drag.length && kept.length && distance(kept[kept.length - 1], drag[drag.length - 1]) > 0.01) kept.push({ ...drag[drag.length - 1] });
  let line = kept;
  for (let pass = 0; pass < 2 && line.length > 2; ++pass) {
    const out: Point[] = [line[0]];
    for (let i = 0; i < line.length - 1; ++i) {
      const a = line[i], b = line[i + 1];
      out.push(point(a.x * 0.75 + b.x * 0.25, a.y * 0.75 + b.y * 0.25), point(a.x * 0.25 + b.x * 0.75, a.y * 0.25 + b.y * 0.75));
    }
    out.push(line[line.length - 1]);
    line = out;
  }
  return line;
}
/** Draws a stroke for `kind` along `drag` and lays the kind's places again. Its id, or 0 when nothing was drawn. */
export function addStroke(town: Town, kind: UnitType, drag: readonly Point[]): number {
  if (!formationKinds.includes(kind)) return 0;
  const points = smoothStroke(drag.filter((q) => drawable(town, q)));
  if (!points.length) return 0;
  const paint = paintOf(town), id = paint.next++;
  paint.strokes.push({ id, kind, points });
  arrange(town);
  return id;
}
/** Paints tiles for `kind`: one stroke through their middles (the studies and the tests lay their lines so). */
export function paintCells(town: Town, kind: UnitType, cells: readonly number[]): number {
  const width = town.world.width(),
    through = cells.filter((cell) => paintable(town, cell)).map((cell) => point((cell % width) + 0.5, Math.trunc(cell / width) + 0.5));
  return through.length && addStroke(town, kind, through) ? through.length : 0;
}
/** The eraser: the stroke nearest `at` within `paintRules.erase`, of any kind, is taken away. True when one was. */
export function eraseStroke(town: Town, at: Point): boolean {
  const paint = paints.get(town);
  if (!paint) return false;
  let best = -1, gap = paintRules.erase;
  paint.strokes.forEach((stroke, i) => {
    for (let k = 0; k < stroke.points.length; ++k) {
      const a = stroke.points[k], b = stroke.points[Math.min(k + 1, stroke.points.length - 1)], d = toSegment(at, a, b);
      if (d <= gap) [best, gap] = [i, d];
    }
  });
  if (best < 0) return false;
  paint.strokes.splice(best, 1);
  arrange(town);
  return true;
}
function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy,
    t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return distance(p, point(a.x + dx * t, a.y + dy * t));
}
/** Clears the formation of `kind`, or every kind's: its units go back to defending round their homes. */
export function clearPaint(town: Town, kind?: UnitType): void {
  const paint = paints.get(town);
  if (!paint) return;
  paint.strokes = kind ? paint.strokes.filter((stroke) => stroke.kind !== kind) : [];
  arrange(town);
}
/** A point and the way along a stroke at a length along it. */
function along(line: readonly Point[], at: number): { at: Point; dx: number; dy: number } {
  for (let i = 0; i < line.length - 1; ++i) {
    const a = line[i], b = line[i + 1], len = distance(a, b);
    if (at <= len || i === line.length - 2) {
      const t = len ? Math.min(1, at / len) : 0;
      return { at: point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), dx: len ? (b.x - a.x) / len : 1, dy: len ? (b.y - a.y) / len : 0 };
    }
    at -= len;
  }
  return { at: line[0], dx: 1, dy: 0 };
}
const lengthOf = (line: readonly Point[]): number => line.slice(1).reduce((sum, q, i) => sum + distance(line[i], q), 0);
/** The places for `count` units along `strokes` (see the file's head). */
export function formationSpots(town: Town, strokes: readonly FormationStroke[], count: number): Point[] {
  if (!count || !strokes.length) return [];
  const lines = strokes.map((stroke) => ({ line: stroke.points, length: lengthOf(stroke.points) })),
    total = lines.reduce((sum, l) => sum + l.length, 0);
  // A dab with no length to speak of: they gather round its point, ring by ring.
  if (total < paintRules.spacing) {
    const at = lines[0].line[0], spots: Point[] = [at];
    for (let ring = 1; spots.length < count; ++ring)
      for (let k = 0; k < 6 * ring && spots.length < count; ++k) {
        const a = (k / (6 * ring)) * Math.PI * 2, q = point(at.x + Math.cos(a) * ring * paintRules.spacing, at.y + Math.sin(a) * ring * paintRules.spacing);
        spots.push(drawable(town, q) ? q : town.grid.nearestWalkable(q));
      }
    return spots;
  }
  const
    // How many one row holds: a place every `spacing` along, at least one a stroke.
    perRow = Math.max(lines.length, Math.floor(total / paintRules.spacing) + lines.length),
    rows = Math.ceil(count / perRow),
    spots: Point[] = [];
  for (let row = 0; row < rows && spots.length < count; ++row) {
    // Row 0 on the line, then one side and the other, a spacing further each time.
    const side = row === 0 ? 0 : (row % 2 ? 1 : -1) * Math.ceil(row / 2) * paintRules.spacing,
      here = Math.min(perRow, count - spots.length);
    for (let i = 0; i < here; ++i) {
      // Evenly along the strokes' whole length; a single stroke of no length holds its point.
      let at = total > 0 ? ((i + 0.5) * total) / here : 0, l = 0;
      while (l < lines.length - 1 && at > lines[l].length) at -= lines[l++].length;
      const p = along(lines[l].line, at), q = point(p.at.x - p.dy * side, p.at.y + p.dx * side);
      spots.push(drawable(town, q) ? q : town.grid.nearestWalkable(q));
    }
  }
  return spots;
}
/** The living units of `kind`. */
const unitsOf = (town: TownState, kind: UnitType) => town.folk.filter((p) => isSprout(p) && p.health > 0 && unitTypeOf(p) === kind);
/** How many of each painted kind live, to tell when the places must be laid again. */
export function formationCount(town: TownState): string {
  const map = paintedKinds(town);
  if (!map.size) return '';
  return formationKinds.map((kind) => (map.get(kind)?.length ? unitsOf(town, kind).length : 0)).join(',');
}
/** The places of each painted kind, laid again by the smallest moves (see the file's head). */
/** Whether a living unit of a painted kind has no place yet: one just born or merged. */
export function unplaced(town: TownState): boolean {
  const map = paintedKinds(town);
  return formationKinds.some((kind) => !!map.get(kind)?.length && unitsOf(town, kind).some((p) => !placedAt(town, p.id)));
}
export function arrange(town: Town): void {
  for (const kind of formationKinds) {
    const units = unitsOf(town, kind),
      spots = formationSpots(town, paintedKinds(town).get(kind) ?? [], units.length),
      free = spots.map(() => true),
      places = new Map<number, Point>(),
      middle = spots.length ? point(spots.reduce((s, q) => s + q.x, 0) / spots.length, spots.reduce((s, q) => s + q.y, 0) / spots.length) : null;
    const take = (from: Point): Point | null => {
      let best = -1;
      for (let i = 0; i < spots.length; ++i) if (free[i] && (best < 0 || distance(spots[i], from) < distance(spots[best], from))) best = i;
      if (best < 0) return null;
      free[best] = false;
      return spots[best];
    };
    // Those placed already keep the nearest of the new places, nearest first; then the newcomers.
    const placed = units
      .map((p) => ({ p, at: placedAt(town, p.id) }))
      .filter((u): u is { p: (typeof units)[number]; at: Point } => !!u.at)
      .sort((a, b) => a.p.id - b.p.id);
    for (const { p, at } of placed) {
      const spot = take(at);
      if (spot) places.set(p.id, spot);
    }
    for (const p of units) if (!places.has(p.id) && middle) {
      const spot = take(middle);
      if (spot) places.set(p.id, spot);
    }
    setKindPlaces(town, kind, places);
  }
}
