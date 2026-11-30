// Who does what by day and by night, with the rounds' experiment on (`raid-rounds.ts`). The user, 2026-12-01: "And at
// the start of a round let the workers still work. / Workers do not attack, they only work. / When attacked they run
// away and dodge.", "a worker fights only when it has been placed", "Unit placement (drag the current units to move
// them and place them → they fight).", "And those who are not workers do not gather resources or build.", and then,
// reading the Edda: "The workers work by day too (but when placed they do not work → at night, rest". The round is
// the day's battle and the breather the night (`round-sky.ts`). So, at the base (the band keeps its own rules):
// - a worker works by day and never takes up a foe; one closed on or struck runs to the nearest fire or home and goes
//   back to work when the danger is past;
// - a fighting kind never gathers or builds: in the battle it stands about its own home (else a fire) and answers the
//   defence of its home as before;
// - at night (the user, 2026-12-01: "At night just showing them resting will do.") everyone at the base comes home and
//   is seen resting: round the fires, sitting, else by its home;
// - a placed unit (dragged to a spot by the player), worker or fighter, goes to its spot as the day breaks and holds
//   it, striking what comes within its reach; at night it rests round the fires and does not work. A placed unit is
//   out of the band's share.
// The places are transient: a load forgets them.
import { free } from './after-fight';
import { distance, add, point, rotated, scale, sub, type Point } from './geometry';
import { experiment } from './experiments';
import { creaturesNear } from './nearby-units';
import { ownHome, refuge } from './own-home';
import { Activity, type Person } from './person';
import { inPlay } from './play-area';
import { battleNow } from './raid-rounds';
import { isSprout } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';
import { isFighterType, unitTypeOf, type UnitType } from './unit-types';
import { inBattle } from './battle-state';
import { Structure } from './building-catalog';

export const nightRules = {
  /** A raider this near a worker at the base is closing on it: it runs. */
  flee: 2.6,
  /** Tiles from its place within which a placed unit stands there. */
  there: 0.6,
  /** Fighters rest in rings round a fire from this far out, a ring every `ringStep`, twelve a ring. */
  ring: 1.3,
  ringStep: 0.55,
  /** Tiles from its place a placed unit goes after a foe in the battle before it breaks off and comes back. */
  guard: 5,
};
/**
 * The formation (the user, 2026-12-01: "let the placement be kept for each round ... make the placement be restored to
 * fit each unit's branch (and newly added units included)"): slots, each a place for one kind of unit, its order (hold,
 * or advance along `path` when it has one) and the unit in it, -1 while empty. A slot outlives its unit: one whose unit
 * fell is filled again by the nearest unit of its kind that has no slot, out of the battle. Kept for the run in memory,
 * never saved: a load starts without a formation.
 */
export interface Slot {
  id: number;
  kind: UnitType;
  at: Point;
  /** With points, the order is to advance: from `at` along them at dawn, holding at the last. Empty: hold. */
  path: Point[];
  unit: number;
}
interface Formation {
  slots: Slot[];
  next: number;
  /** When empty slots were last filled. */
  filled: number;
}
const formations = new WeakMap<TownState, Formation>();
const formationOf = (town: TownState): Formation => {
  let f = formations.get(town);
  if (!f) formations.set(town, (f = { slots: [], next: 1, filled: -Infinity }));
  return f;
};
/** Every slot of the formation, for the marks on the ground. */
export const slotsOf = (town: TownState): readonly Slot[] => formations.get(town)?.slots ?? [];
/** The slot a unit stands in, if it does. */
export const slotOf = (town: TownState, id: number): Slot | undefined => formations.get(town)?.slots.find((slot) => slot.unit === id);
/** Where a unit has been placed, if it has. */
export const placedAt = (town: TownState, id: number): Point | undefined => slotOf(town, id)?.at;
/** Every placed unit's place. */
export function placedSpots(town: TownState): ReadonlyMap<number, Point> {
  return new Map(slotsOf(town).filter((slot) => slot.unit >= 0).map((slot) => [slot.unit, slot.at]));
}
/** A point the player gave, as ground of the play area that can be walked; null when it is not. */
function groundAt(town: Town, at: Point): Point | null {
  if (!inPlay(town.world, at)) return null;
  const spot = town.grid.nearestWalkable(at);
  return distance(spot, at) > 1.5 ? null : spot;
}
/** Takes a unit into a slot: out of the band, its work dropped. */
function take(town: Town, slot: Slot, p: Person): void {
  slot.unit = p.id;
  if (town.band.has(p.id)) {
    town.band.members = town.band.members.filter((m) => m !== p.id);
    town.band.places.delete(p.id);
  }
  p.holding = false;
  free(town, p);
}
/**
 * The player places a tree child at `at` (dragged there), to hold, or with `path` to advance along it: its slot moves
 * there, or a new slot of its kind is made. False when `at` is not ground of the play area that can be walked.
 */
export function placeUnit(town: Town, id: number, at: Point, path: readonly Point[] = []): boolean {
  const p = town.person(id), spot = groundAt(town, at);
  if (!p || !isSprout(p) || p.health <= 0 || !spot) return false;
  const f = formationOf(town),
    slot = slotOf(town, id) ?? { id: f.next++, kind: unitTypeOf(p), at: spot, path: [], unit: -1 };
  if (!f.slots.includes(slot)) f.slots.push(slot);
  slot.at = spot;
  slot.path = path.map((q) => groundAt(town, q)).filter((q): q is Point => !!q);
  if (slot.unit !== id) take(town, slot, p);
  else free(town, p);
  ++town.changes;
  return true;
}
/** The player drags a slot's mark: it moves there (an empty one waits there for its kind). */
export function moveSlot(town: Town, slotId: number, at: Point, path: readonly Point[] = []): boolean {
  const slot = slotsOf(town).find((s) => s.id === slotId), spot = groundAt(town, at);
  if (!slot || !spot) return false;
  slot.at = spot;
  slot.path = path.map((q) => groundAt(town, q)).filter((q): q is Point => !!q);
  return true;
}
/** A slot is taken away (dragged onto Odin): its unit, if any, is let go back to the share and its kind's day. */
export function removeSlot(town: Town, slotId: number): void {
  const f = formations.get(town), slot = f?.slots.find((s) => s.id === slotId);
  if (!f || !slot) return;
  f.slots = f.slots.filter((s) => s !== slot);
  const p = slot.unit >= 0 ? town.person(slot.unit) : undefined;
  if (p) {
    p.holding = false;
    free(town, p);
  }
}
/** A placed unit is let go, its slot with it. */
export function clearPlace(town: Town, id: number): void {
  const slot = slotOf(town, id);
  if (slot) removeSlot(town, slot.id);
}
/** True for a worker at the base with the rounds on that has no place: it never takes up a foe. */
export const shunsFights = (town: TownState, p: Person): boolean =>
  experiment('rounds') && isSprout(p) && !isFighterType(p) && !town.band.has(p.id) && !placedAt(town, p.id);
/** True for a placed unit in the battle with the rounds on: it takes up any foe it recognises, worker or not. */
export const guards = (town: TownState, p: Person): boolean => experiment('rounds') && !!placedAt(town, p.id) && battleNow(town);
/** The day's half of the workers without a place: every other one of them in the order of their ids, so the halves
 * stay even as workers are made and lost. Found once a tick, never saved. */
const shifts = new WeakMap<TownState, { at: number; day: Set<number> }>();
export function dayShift(town: TownState, p: Person): boolean {
  let shift = shifts.get(town);
  if (!shift || shift.at !== town.time) {
    const day = new Set<number>();
    let i = 0;
    for (const w of town.folk)
      if (isSprout(w) && w.health > 0 && !isFighterType(w) && !placedAt(town, w.id) && !town.band.has(w.id)) if (i++ % 2 === 0) day.add(w.id);
    shifts.set(town, (shift = { at: town.time, day }));
  }
  return shift.day.has(p.id);
}
/** Once a tick: slots whose unit fell are empty, an empty slot is filled out of the battle, a placed unit's fight is
 * kept near its place, and an advance goes on from point to point. */
export function tidyPlaces(town: Town): void {
  const f = formations.get(town);
  if (!f?.slots.length) return;
  const battle = experiment('rounds') && battleNow(town);
  for (const slot of f.slots) {
    const p = slot.unit >= 0 ? town.person(slot.unit) : undefined;
    if (!p || p.health <= 0) slot.unit = -1;
    else if (battle) leashPlaced(town, p, anchorOf(town, slot, p));
  }
  if (!battle) advanced.delete(town);
  // Empty slots are filled out of the battle, once a second: the nearest free unit of the slot's kind.
  if (inBattle(town) || town.time - f.filled < 1) return;
  f.filled = town.time;
  const taken = new Set(f.slots.map((slot) => slot.unit));
  for (const slot of f.slots) {
    if (slot.unit >= 0) continue;
    let best: Person | undefined, gap = Infinity;
    for (const q of town.folk)
      if (isSprout(q) && q.health > 0 && !taken.has(q.id) && unitTypeOf(q) === slot.kind) {
        const d = distance(q.position, slot.at);
        if (d < gap || (d === gap && best && q.id < best.id)) [best, gap] = [q, d];
      }
    if (best) {
      take(town, slot, best);
      taken.add(best.id);
    }
  }
}
/** How far along its path each advancing unit has come, in the battle; never saved. */
const advanced = new WeakMap<TownState, Map<number, number>>();
/** Where a placed unit stands to now: its place, or on an advance the point of its path it has come to. */
function anchorOf(town: TownState, slot: Slot, p: Person): Point {
  if (!slot.path.length) return slot.at;
  const way = [slot.at, ...slot.path], step = advanced.get(town)?.get(p.id) ?? 0;
  return way[Math.min(step, way.length - 1)];
}
function advance(town: TownState, slot: Slot, p: Person): void {
  let map = advanced.get(town);
  if (!map) advanced.set(town, (map = new Map()));
  map.set(p.id, Math.min((map.get(p.id) ?? 0) + 1, slot.path.length));
}
/**
 * Once a tick for a tree child at the base out of a fight, before the work that follows a fight: null when none of the
 * day's and night's rules applies (the switch off, a worker with nothing near), else what `runMode` returns.
 */
export function stepNightRole(town: Town, p: Person): boolean | null {
  if (!experiment('rounds') || !isSprout(p)) return null;
  const slot = slotOf(town, p.id), spot = slot?.at, battle = battleNow(town);
  if (slot && battle) return holdPlace(town, p, slot);
  if (p.holding) {
    p.holding = false;
    if (p.activity === Activity.Holding) p.activity = Activity.Idle;
  }
  // Workers work in two shifts (the user, 2026-12-01: "Workers do shift work: morning and night, only half the units
  // work."): one half by day, the other by night; the half off shift rests. A worker at work runs from what closes on it.
  if (!isFighterType(p) && !spot) return dayShift(town, p) === battle ? flee(town, p) : rest(town, p, false);
  // A fighting kind, and a placed unit, rests by night.
  return rest(town, p, battle && !spot);
}
/**
 * A placed unit in the battle guards its place: it stands there and takes up any foe it recognises (`fight`, the
 * common range), and comes back to its place after, or when the fight would take it farther than `guard`. With the
 * order to advance it goes from its place along its path at dawn, fighting what it meets, and holds at the path's end;
 * hurt, it fights on (the night mends it); when the day is held it comes home with everyone.
 */
function holdPlace(town: Town, p: Person, slot: Slot): boolean {
  const spot = anchorOf(town, slot, p);
  if (distance(p.position, spot) <= nightRules.there) {
    // On an advance, once the day has broken, it goes on to the next point of its path.
    if (slot.path.length && inBattle(town) && spot !== slot.path.at(-1)) {
      advance(town, slot, p);
      return holdPlace(town, p, slot);
    }
    p.path = [];
    p.activity = Activity.Idle;
    return true;
  }
  if (p.moving() && p.activity === Activity.Moving && p.task === Activity.Idle) return false;
  free(town, p);
  if (!town.walkTo(p, spot)) {
    p.activity = Activity.Idle;
    return true;
  }
  p.activity = Activity.Moving;
  return false;
}
/** True while a placed unit's fight is within its guard of its place; else the fight is broken off. */
function leashPlaced(town: Town, p: Person, spot: Point): void {
  if (p.activity !== Activity.Fighting && p.task !== Activity.Fighting) return;
  if (distance(p.position, spot) <= nightRules.guard || p.swing) return;
  p.foe = -1;
  p.ordered = p.aggressive = false;
  p.task = Activity.Idle;
  p.activity = Activity.Idle;
  p.path = [];
}
/** A worker closed on runs toward the nearest fire or home, else straight away from the raider. Null when safe. */
function flee(town: Town, p: Person): boolean | null {
  const near = creaturesNear(town, p.position, nightRules.flee).find((m) => m.raider && m.health > 0);
  if (!near) return null;
  const shelter = refuge(town, p.position),
    away = sub(p.position, near.position),
    gap = Math.max(0.01, Math.hypot(away.x, away.y)),
    shelterAway = shelter && distance(shelter.center, near.position) > distance(p.position, near.position),
    to = town.grid.nearestWalkable(shelterAway ? shelter!.door() : add(p.position, scale(away, 4 / gap)));
  if (p.moving() && p.activity === Activity.Moving && p.task === Activity.Idle && distance(p.goal, to) < 1) return false;
  free(town, p);
  if (!town.walkTo(p, to)) return null;
  p.goal = { ...to };
  p.activity = Activity.Moving;
  return false;
}
/**
 * Rests round the nearest fire (else its home, else where it stands); `atHome`, in the battle, round its own home first
 * instead, so that it answers the defence there. True while it stands there.
 */
function rest(town: Town, p: Person, atHome: boolean): boolean {
  if (p.task !== Activity.Idle || p.carrying > 0) free(town, p);
  const fire = refuge(town, p.position, true),
    home = (atHome ? ownHome(town, p) : null) ?? fire ?? ownHome(town, p) ?? refuge(town, p.position);
  if (!home) {
    p.activity = Activity.Idle;
    return true;
  }
  const index = p.id % 72,
    ring = Math.floor(index / 12),
    turn = ((index % 12) / 12) * Math.PI * 2 + ring * 0.26,
    middle = home.kind === Structure.Campfire ? home.center : home.door(),
    at = town.grid.nearestWalkable(add(middle, rotated(point(nightRules.ring + ring * nightRules.ringStep, 0), turn)));
  if (distance(p.position, at) <= 0.7) {
    p.path = [];
    p.activity = Activity.Idle;
    // Seen resting: round a fire it sits (`campfireRest`, the sit clip).
    if (home.kind === Structure.Campfire) p.campfireRest = home.id;
    return true;
  }
  if (p.moving() && p.activity === Activity.Moving) return false;
  if (!town.walkTo(p, at)) {
    p.activity = Activity.Idle;
    return true;
  }
  p.activity = Activity.Moving;
  return false;
}
