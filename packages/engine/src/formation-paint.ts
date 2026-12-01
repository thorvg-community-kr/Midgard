// The formation, drawn like a road. The user, 2026-12-01: "Let's just make it possible to draw a formation. If you draw a
// formation like building a road, the current units are divided in a suitable proportion and placed automatically.",
// "If they cannot be divided suitably, put them in from the middle. And if [the drawn formation] is too large for the
// number of units, calculate the ratio and place the units sparsely." and "When Odin creates units at that time ... that
// unit joins the formation at once (but not an algorithm that moves the current units too much: units already placed
// move as little as possible ...)". So the player paints ground tiles for a fighting kind (never workers: they work);
// that kind's living units are spread over its painted tiles: one a tile; fewer units than tiles, evenly along what was
// painted; more, the rest packed in from the middle outward. Each unit's place is a slot of the formation
// (`night-roles.ts`), held in the battle. The places are laid again when the count of a kind changes out of the battle
// or the paint changes, by the smallest moves: every unit already placed takes the nearest of the new places, and a
// newcomer the free one nearest the middle. Nothing is saved: a load starts with no formation.
import { distance, point, type Point } from './geometry';
import { placedAt, setKindPlaces } from './night-roles';
import { inPlay } from './play-area';
import { isSprout } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';
import { unitTypeOf, type UnitType } from './unit-types';

export const paintRules = {
  /** Places within a painted tile once there are more units than tiles: a quarter tile from its middle, half apart. */
  inset: 0.25,
  /** The spacing of the places packed out past the painted tiles when even those are full. */
  pack: 0.5,
};
/** The kinds a formation is painted for. */
export const formationKinds: readonly UnitType[] = ['warrior', 'archer', 'mage', 'breaker'];
const paints = new WeakMap<TownState, Map<UnitType, number[]>>();
const paintOf = (town: TownState): Map<UnitType, number[]> => {
  let map = paints.get(town);
  if (!map) paints.set(town, (map = new Map()));
  return map;
};
/** The tiles painted for `kind`, in the order they were painted. */
export const paintedCells = (town: TownState, kind: UnitType): readonly number[] => paints.get(town)?.get(kind) ?? [];
/** Every kind's painted tiles. */
export const paintedKinds = (town: TownState): ReadonlyMap<UnitType, readonly number[]> => paints.get(town) ?? new Map();
/** A tile can be painted: walkable ground of the play area. */
export function paintable(town: Town, cell: number): boolean {
  const map = town.world, x = cell % map.width(), y = Math.trunc(cell / map.width()), at = point(x + 0.5, y + 0.5);
  return map.inside(x, y) && inPlay(map, at) && town.grid.walkable(at);
}
/** Paints tiles for `kind`; a tile painted for another kind becomes this kind's. How many were new. */
export function paintCells(town: Town, kind: UnitType, cells: readonly number[]): number {
  if (!formationKinds.includes(kind)) return 0;
  const map = paintOf(town);
  let added = 0;
  for (const cell of cells) {
    if (!paintable(town, cell)) continue;
    for (const [other, list] of map) {
      if (other === kind) continue;
      const at = list.indexOf(cell);
      if (at >= 0) list.splice(at, 1);
    }
    const list = map.get(kind) ?? [];
    if (list.includes(cell)) continue;
    list.push(cell);
    map.set(kind, list);
    ++added;
  }
  if (added) arrange(town);
  return added;
}
/** Clears the formation of `kind`, or every kind's: its units go back to defending round their homes. */
export function clearPaint(town: Town, kind?: UnitType): void {
  const map = paints.get(town);
  if (!map) return;
  if (kind) map.delete(kind);
  else map.clear();
  arrange(town);
}
const centre = (town: TownState, cell: number): Point => {
  const width = town.world.width();
  return point((cell % width) + 0.5, Math.trunc(cell / width) + 0.5);
};
/** The places for `count` units over `cells` (see the file's head). */
export function formationSpots(town: Town, cells: readonly number[], count: number): Point[] {
  if (!count || !cells.length) return [];
  if (count <= cells.length)
    return Array.from({ length: count }, (_, i) => centre(town, cells[Math.floor(((i + 0.5) * cells.length) / count)]));
  const middles = cells.map((cell) => centre(town, cell)),
    middle = point(middles.reduce((s, q) => s + q.x, 0) / middles.length, middles.reduce((s, q) => s + q.y, 0) / middles.length),
    d = paintRules.inset,
    inside = middles.flatMap((q) => [point(q.x - d, q.y - d), point(q.x + d, q.y - d), point(q.x - d, q.y + d), point(q.x + d, q.y + d)]),
    byMiddle = (a: Point, b: Point) => distance(a, middle) - distance(b, middle) || a.y - b.y || a.x - b.x;
  inside.sort(byMiddle);
  if (count <= inside.length) return inside.slice(0, count);
  // Fuller still: places packed out round the middle, on walkable ground of the play area.
  const spots = [...inside], step = paintRules.pack, taken = new Set(spots.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`));
  for (let ring = 1; spots.length < count && ring < 40; ++ring) {
    const around: Point[] = [];
    for (let i = -ring; i <= ring; ++i)
      for (let j = -ring; j <= ring; ++j) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const q = point(Math.round((middle.x + i * step) / step) * step + d, Math.round((middle.y + j * step) / step) * step + d),
          key = `${q.x.toFixed(2)},${q.y.toFixed(2)}`;
        if (taken.has(key) || !inPlay(town.world, q) || !town.grid.walkable(q)) continue;
        taken.add(key);
        around.push(q);
      }
    around.sort(byMiddle);
    spots.push(...around.slice(0, count - spots.length));
  }
  return spots;
}
/** The living units of `kind`. */
const unitsOf = (town: TownState, kind: UnitType) => town.folk.filter((p) => isSprout(p) && p.health > 0 && unitTypeOf(p) === kind);
/** How many of each painted kind live, to tell when the places must be laid again. */
export function formationCount(town: TownState): string {
  const map = paints.get(town);
  if (!map?.size) return '';
  return formationKinds.map((kind) => (map.get(kind)?.length ? unitsOf(town, kind).length : 0)).join(',');
}
/** The places of each painted kind, laid again by the smallest moves (see the file's head). */
export function arrange(town: Town): void {
  for (const kind of formationKinds) {
    const units = unitsOf(town, kind),
      spots = formationSpots(town, paintedCells(town, kind), units.length),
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
