import { raidableBuilding } from './gate-progression';
import { distance, type Point } from './geometry';
import type { Monster, Person } from './person';
import type { TownState } from './town-state';
import { isSeat } from './building-catalog';
import { besieged, siegeRaids } from './raid-progression';
import { sproutCombatRules } from './sprout-rules';
import { bounded, nearPlay } from './play-area';

// Who stands near a point, without asking everyone: creatures and people are bucketed by block of tiles once a
// tick, so a search for a target touches only the blocks within its reach.

const block = 4;
/** A unit may have stepped or been thrown this far since the buckets were filled; callers test the true distance. */
const slack = 2.5;

class Buckets<T extends { position: Point }> {
  // Blocks as one flat table (`starts` into `items`, by row then column, each block's units in list order): a search
  // reads arrays where a map of blocks was asked for every block it touched.
  private readonly left: number;
  private readonly top: number;
  private readonly columns: number;
  private readonly rows: number;
  private readonly starts: Int32Array;
  private readonly items: Int32Array;
  constructor(readonly units: readonly T[]) {
    const n = units.length,
      cells = new Int32Array(n);
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (let i = 0; i < n; ++i) {
      const { x, y } = units[i].position,
        cx = Math.floor(x / block),
        cy = Math.floor(y / block);
      // A unit with no place to stand in is never found, as no block is ever looked up for it.
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
      left = Math.min(left, cx);
      right = Math.max(right, cx);
      top = Math.min(top, cy);
      bottom = Math.max(bottom, cy);
    }
    const any = left <= right;
    this.left = any ? left : 0;
    this.top = any ? top : 0;
    this.columns = any ? right - left + 1 : 0;
    this.rows = any ? bottom - top + 1 : 0;
    const starts = (this.starts = new Int32Array(this.columns * this.rows + 1));
    for (let i = 0; i < n; ++i) {
      const { x, y } = units[i].position,
        cx = Math.floor(x / block),
        cy = Math.floor(y / block);
      cells[i] = Number.isFinite(cx) && Number.isFinite(cy) ? (cy - this.top) * this.columns + (cx - this.left) : -1;
      if (cells[i] >= 0) ++starts[cells[i] + 1];
    }
    for (let c = 0; c < this.columns * this.rows; ++c) starts[c + 1] += starts[c];
    const items = (this.items = new Int32Array(starts[this.columns * this.rows])),
      next = starts.slice(0, -1);
    for (let i = 0; i < n; ++i) if (cells[i] >= 0) items[next[cells[i]]++] = i;
  }
  /** The table's place of block (`cx`, `cy`), or -1 where nobody stands. */
  private cell(cx: number, cy: number): number {
    const col = cx - this.left,
      row = cy - this.top;
    return col < 0 || row < 0 || col >= this.columns || row >= this.rows ? -1 : row * this.columns + col;
  }
  /**
   * Everyone who may stand within `reach`, in the order of the list when `ordered`. A tight query matches the
   * strict radius of `inside`, while still visiting blocks whose occupants may have moved since indexing.
   */
  near(at: Point, reach: number, ordered: boolean, accepts?: (unit: T) => boolean, tight = false): T[] {
    const span = reach + slack,
      left = Math.max(Math.floor((at.x - span) / block), this.left),
      right = Math.min(Math.floor((at.x + span) / block), this.left + this.columns - 1),
      top = Math.max(Math.floor((at.y - span) / block), this.top),
      bottom = Math.min(Math.floor((at.y + span) / block), this.top + this.rows - 1),
      edge = reach * reach,
      limit = tight ? edge * 1.001 : span * span,
      nearEdge = edge * 0.999,
      { starts, items, units } = this,
      out: T[] = [];
    // In a melee the search often covers every occupied block. The roster is
    // already in tie-breaking order. Only scan it directly if every unit was indexed.
    if (ordered && items.length === units.length && left === this.left && right - left + 1 === this.columns &&
        top === this.top && bottom - top + 1 === this.rows) {
      for (const unit of units) {
        const p = unit.position, dx = p.x - at.x, dy = p.y - at.y, square = dx * dx + dy * dy;
        if (square <= limit && (!tight || square < nearEdge || distance(p, at) < reach) && (!accepts || accepts(unit))) out.push(unit);
      }
      return out;
    }
    const marks = ordered ? (this.marks ??= new Uint8Array(units.length)) : null;
    let first = units.length,
      last = -1;
    for (let cy = top; cy <= bottom; ++cy)
      for (let cx = left, c = (cy - this.top) * this.columns + (cx - this.left); cx <= right; ++cx, ++c)
        for (let k = starts[c], end = starts[c + 1]; k < end; ++k) {
          const index = items[k],
            p = units[index].position,
            dx = p.x - at.x,
            dy = p.y - at.y,
            square = dx * dx + dy * dy;
          if (square <= limit && (!tight || square < nearEdge || distance(p, at) < reach) && (!accepts || accepts(units[index]))) {
            if (!marks) out.push(units[index]);
            else {
              // In the list's order without sorting: each found one is marked, and the marks are read in order.
              marks[index] = 1;
              if (index < first) first = index;
              if (index > last) last = index;
            }
          }
        }
    if (!marks) return out;
    for (let index = first; index <= last; ++index)
      if (marks[index]) {
        marks[index] = 0;
        out.push(units[index]);
      }
    return out;
  }
  /** Whether anyone who may stand within `reach` passes `test`, as `near` would offer them, without a list. */
  any(at: Point, reach: number, test: (unit: T) => boolean): boolean {
    const span = reach + slack,
      left = Math.max(Math.floor((at.x - span) / block), this.left),
      right = Math.min(Math.floor((at.x + span) / block), this.left + this.columns - 1),
      top = Math.max(Math.floor((at.y - span) / block), this.top),
      bottom = Math.min(Math.floor((at.y + span) / block), this.top + this.rows - 1),
      limit = span * span,
      { starts, items, units } = this;
    for (let cy = top; cy <= bottom; ++cy)
      for (let cx = left, c = (cy - this.top) * this.columns + (cx - this.left); cx <= right; ++cx, ++c)
        for (let k = starts[c], end = starts[c + 1]; k < end; ++k) {
          const unit = units[items[k]],
            dx = unit.position.x - at.x,
            dy = unit.position.y - at.y;
          if (dx * dx + dy * dy <= limit && test(unit)) return true;
        }
    return false;
  }
  private marks?: Uint8Array;
  /** Visits who stands round `at` block by block, nearest blocks first, and stops once nobody farther out can be
   * nearer than `best()`: the distance of what the visitor has already taken, or Infinity. */
  outward(at: Point, reach: number, visit: (unit: T) => void, best: () => number): void {
    const cx = Math.floor(at.x / block),
      cy = Math.floor(at.y / block),
      rings = Math.ceil((reach + slack) / block),
      { starts, items, units } = this;
    for (let ring = 0; ring <= rings; ++ring) {
      // Every block of a ring lies at least `ring - 1` blocks away.
      if (ring > 1 && best() + slack <= (ring - 1) * block) return;
      for (let y = cy - ring; y <= cy + ring; ++y) {
        const edge = y === cy - ring || y === cy + ring;
        for (let x = cx - ring; x <= cx + ring; x += edge ? 1 : 2 * ring || 1) {
          const c = this.cell(x, y);
          if (c >= 0) for (let k = starts[c], end = starts[c + 1]; k < end; ++k) visit(units[items[k]]);
        }
      }
    }
  }
}
interface Filled {
  serial: number;
  beasts: readonly Monster[];
  animals: readonly Monster[];
  folk: readonly Person[];
  count: number;
  creatures: Buckets<Monster> | null;
  byId: Map<number, Monster> | null;
  people: Buckets<Person> | null;
  wounded: Buckets<Person> | null;
  raid: boolean | null;
}
const serials = new WeakMap<TownState, number>(),
  filled = new WeakMap<TownState, Filled>();

/** Units have moved: the next search fills the buckets again. */
export function unitsMoved(town: TownState): void {
  serials.set(town, (serials.get(town) ?? 0) + 1);
}
function current(town: TownState): Filled {
  const serial = serials.get(town) ?? 0,
    count = town.beasts.length + town.animals.length * 4096 + town.folk.length * 16777216;
  let state = filled.get(town);
  if (
    !state || state.serial !== serial || state.beasts !== town.beasts || state.animals !== town.animals ||
    state.folk !== town.folk || state.count !== count
  ) {
    state = { serial, beasts: town.beasts, animals: town.animals, folk: town.folk, count, creatures: null, byId: null, people: null, wounded: null, raid: null };
    filled.set(town, state);
  }
  return state;
}
/**
 * The creatures Odin's side knows of, monsters first: in a game with bounds, those in the play area or on its rim.
 * What walks the land beyond is not his to fight until it comes in (`play-area.ts`).
 */
function known(town: TownState): Monster[] {
  const all = [...town.beasts, ...town.animals];
  return bounded(town) ? all.filter((m) => nearPlay(town.world, m.position)) : all;
}
/** Monsters and animals that may stand within `reach` of `at`, monsters first, each in the town's own order
 * when `ordered`. The caller tests health and the true distance. */
export function creaturesNear(town: TownState, at: Point, reach: number, ordered = false): Monster[] {
  const state = current(town);
  state.creatures ??= new Buckets(known(town));
  return state.creatures.near(at, reach, ordered);
}
/** People that may stand within `reach` of `at`, in the town's own order. Tight queries check the exact radius. */
export function peopleNear(town: TownState, at: Point, reach: number, accepts?: (person: Person) => boolean, tight = false): Person[] {
  const state = current(town);
  state.people ??= new Buckets(town.folk);
  // Only order the people the caller can use. Preserve the town order for ties.
  return state.people.near(at, reach, true, accepts, tight);
}
/** Whether any of the people who may stand within `reach` of `at` passes `test`: `peopleNear(...).some(test)`. */
export function personNearWhere(town: TownState, at: Point, reach: number, test: (person: Person) => boolean): boolean {
  const state = current(town);
  state.people ??= new Buckets(town.folk);
  return state.people.any(at, reach, test);
}
/** Healing scans the wounded once per tick, then looks only in the mage's vicinity. */
export function woundedNear(town: TownState, at: Point, reach: number): Person[] {
  const state = current(town);
  state.wounded ??= new Buckets(town.folk.filter((p) => p.health > 0 && p.health < sproutCombatRules.heal.below));
  return state.wounded.near(at, reach, true);
}
/** Visits the creatures round `at` from the nearest blocks outward; see `Buckets.outward`. */
export function creaturesOutward(town: TownState, at: Point, reach: number, visit: (m: Monster) => void, best: () => number): void {
  const state = current(town);
  state.creatures ??= new Buckets(known(town));
  state.creatures.outward(at, reach, visit, best);
}
/** The monster or animal with this id, without searching the lists. */
export function creatureById(town: TownState, id: number): Monster | null {
  if (id < 0) return null;
  const state = current(town);
  if (!state.byId) {
    state.byId = new Map();
    for (const group of [town.animals, town.beasts]) for (const m of group) state.byId.set(m.id, m);
  }
  return state.byId.get(id) ?? null;
}
/** `distance(a, b) <= reach`, taking the root only at the very edge. */
export function within(a: Point, b: Point, reach: number): boolean {
  const dx = a.x - b.x,
    dy = a.y - b.y,
    gap = dx * dx + dy * dy,
    edge = reach * reach;
  return gap < edge * 0.999 || (gap <= edge * 1.001 && distance(a, b) <= reach);
}
/** `distance(a, b) < reach`, taking the root only at the very edge. */
export function inside(a: Point, b: Point, reach: number): boolean {
  const dx = a.x - b.x,
    dy = a.y - b.y,
    gap = dx * dx + dy * dy,
    edge = reach * reach;
  return gap < edge * 0.999 || (gap <= edge * 1.001 && distance(a, b) < reach);
}
/** A raid is on: any raider afield, or in the besieged game, where some are always afield, one near a standing building. */
export function raidAfoot(town: TownState): boolean {
  const state = current(town);
  if (state.raid !== null) return state.raid;
  if (!besieged(town)) return (state.raid = town.beasts.some((m) => m.raider));
  return (state.raid = town.placed.some(b => raidableBuilding(town, b) &&
    creaturesNear(town, b.center, siegeRaids.alarmReach).some(m => m.raider && m.health > 0 &&
      within(m.position, b.center, siegeRaids.alarmReach))));
}
