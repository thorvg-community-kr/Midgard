import { raidableBuilding } from './gate-progression';
import { distance, type Point } from './geometry';
import type { Monster, Person } from './person';
import type { TownState } from './town-state';
import { isSeat } from './building-catalog';
import { besieged, siegeRaids } from './raid-progression';
import { sproutCombatRules } from './sprout-rules';

// Who stands near a point, without asking everyone: creatures and people are bucketed by block of tiles once a
// tick, so a search for a target touches only the blocks within its reach.

const block = 4;
/** A unit may have stepped or been thrown this far since the buckets were filled; callers test the true distance. */
const slack = 2.5;

class Buckets<T extends { position: Point }> {
  private cells = new Map<number, number[]>();
  constructor(readonly units: readonly T[]) {
    for (let i = 0; i < units.length; ++i) {
      const { x, y } = units[i].position,
        key = Math.floor(y / block) * 8192 + Math.floor(x / block),
        cell = this.cells.get(key);
      if (cell) cell.push(i);
      else this.cells.set(key, [i]);
    }
  }
  /** Everyone who may stand within `reach`, in the order of the list when `ordered`. */
  near(at: Point, reach: number, ordered: boolean, accepts?: (unit: T) => boolean): T[] {
    const span = reach + slack,
      left = Math.floor((at.x - span) / block),
      right = Math.floor((at.x + span) / block),
      top = Math.floor((at.y - span) / block),
      bottom = Math.floor((at.y + span) / block),
      limit = span * span,
      found: number[] = [];
    for (let cy = top; cy <= bottom; ++cy)
      for (let cx = left; cx <= right; ++cx) {
        const cell = this.cells.get(cy * 8192 + cx);
        if (!cell) continue;
        for (const index of cell) {
          const p = this.units[index].position,
            dx = p.x - at.x,
            dy = p.y - at.y;
          if (dx * dx + dy * dy <= limit && (!accepts || accepts(this.units[index]))) found.push(index);
        }
      }
    if (ordered && found.length > 1) found.sort((a, b) => a - b);
    return found.map((index) => this.units[index]);
  }
  /** Visits who stands round `at` block by block, nearest blocks first, and stops once nobody farther out can be
   * nearer than `best()`: the distance of what the visitor has already taken, or Infinity. */
  outward(at: Point, reach: number, visit: (unit: T) => void, best: () => number): void {
    const cx = Math.floor(at.x / block),
      cy = Math.floor(at.y / block),
      rings = Math.ceil((reach + slack) / block);
    for (let ring = 0; ring <= rings; ++ring) {
      // Every block of a ring lies at least `ring - 1` blocks away.
      if (ring > 1 && best() + slack <= (ring - 1) * block) return;
      for (let y = cy - ring; y <= cy + ring; ++y) {
        const edge = y === cy - ring || y === cy + ring;
        for (let x = cx - ring; x <= cx + ring; x += edge ? 1 : 2 * ring || 1) {
          const cell = this.cells.get(y * 8192 + x);
          if (cell) for (const index of cell) visit(this.units[index]);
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
/** Monsters and animals that may stand within `reach` of `at`, monsters first, each in the town's own order
 * when `ordered`. The caller tests health and the true distance. */
export function creaturesNear(town: TownState, at: Point, reach: number, ordered = false): Monster[] {
  const state = current(town);
  state.creatures ??= new Buckets([...town.beasts, ...town.animals]);
  return state.creatures.near(at, reach, ordered);
}
/** People that may stand within `reach` of `at`, in the town's own order. */
export function peopleNear(town: TownState, at: Point, reach: number, accepts?: (person: Person) => boolean): Person[] {
  const state = current(town);
  state.people ??= new Buckets(town.folk);
  // Only order the people the caller can use. Preserve the town order for ties.
  return state.people.near(at, reach, true, accepts);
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
  state.creatures ??= new Buckets([...town.beasts, ...town.animals]);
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
