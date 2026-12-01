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
import { strikerOf } from './worker-strikes';
import { distance, add, point, project, rotated, scale, sub, type Point } from './geometry';
import { experiment } from './experiments';
import { creaturesNear } from './nearby-units';
import { ownHome, refuge } from './own-home';
import { Activity, type Person } from './person';
import { inPlay } from './play-area';
import { battleNow, firstPreparation, roundOutlook } from './raid-rounds';
import { isSprout } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';
import { isFighterType, unitTypeOf, type UnitType } from './unit-types';
import { dayPhase, inBattle } from './battle-state';
import { Structure } from './building-catalog';
import { seatRank } from './formation-places';
import { sproutTier } from './sprout-rules';

export const nightRules = {
  /** A worker struck runs from a raider this near. */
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
  /** Clock time the player last placed it: one placed in the night goes to its place then, not at dawn. */
  placed?: number;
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
  slot.placed = town.time;
  slot.path = path.map((q) => groundAt(town, q)).filter((q): q is Point => !!q);
  if (slot.unit !== id) take(town, slot, p);
  else free(town, p);
  ++town.changes;
  return true;
}
/**
 * How a selection is set out (`placeGroup`): places across and ranks apart, in tiles, and the widest rank. The user,
 * 2026-12-01: "the spacing seems too wide ... they gather tightly, densely." Shoulder to shoulder, as close as a place
 * can be and still be one's own: a walker coming to a spot within `standingRoom` (0.48) of one standing there is turned
 * aside (`arrivalSpot`), so a place is just over that apart, more for the larger merged tiers (`tierScale`). It was
 * 0.75 across and 0.85 between ranks.
 */
export const groupRules = { across: 0.5, depth: 0.52, widest: 10, tierScale: [1, 1, 1.25, 1.5] as readonly number[] };
/** The rank a tree child takes in a placed group: blades and breakers in front, then bows and staffs, workers last. */
export function groupRank(p: Person): number {
  const kind = unitTypeOf(p);
  return kind === 'warrior' || kind === 'breaker' ? 0 : kind === 'archer' || kind === 'mage' ? 1 : 2;
}
/**
 * The player places a selection at `at` (the user, 2026-12-01: "like an RTS: select units by dragging, and place
 * them"): a formation facing `toward` (the way in), ranks by `groupRank` front to back, each rank as wide as the
 * selection's square root allows (at most `widest`), its places taken without crossings (`seatRank`). Each unit gets a
 * slot of its kind at its place, to hold, or with `path` to advance along it. Returns how many were placed.
 */
export function placeGroup(town: Town, ids: readonly number[], at: Point, toward: Point, path: readonly Point[] = []): number {
  const units = livingOf(town, ids);
  if (!units.length || !groundAt(town, at)) return 0;
  const gap = sub(toward, at), long = Math.hypot(gap.x, gap.y) || 1,
    width = Math.max(3, Math.min(groupRules.widest, Math.ceil(Math.sqrt(units.length * 2))));
  return placeLaid(town, layRanks(units, at, scale(gap, 1 / long), width), path);
}
/**
 * The player draws a line with a right drag (the user, 2026-12-01: "There is no feature to set a line's facing by
 * dragging"): the selection forms its ranks along the line from `a` to `b`, as wide as the line is long, deeper when it
 * is short, facing forward from it as an RTS player draws it: drawn from its left end to its right end on the screen,
 * the front is up the screen from it (`lineFront`). Returns how many were placed.
 */
export function placeAlong(town: Town, ids: readonly number[], a: Point, b: Point, path: readonly Point[] = []): number {
  const laid = layAlong(town, ids, a, b);
  return laid ? placeLaid(town, laid.places, path) : 0;
}
/** Where a line drawn from `a` to `b` would set each of the selection, and its front: the preview while it is drawn. */
export function layAlong(town: Town, ids: readonly number[], a: Point, b: Point): { places: { unit: Person; at: Point }[]; front: Point; middle: Point } | null {
  const units = livingOf(town, ids);
  if (!units.length) return null;
  const along = sub(b, a), long = Math.hypot(along.x, along.y);
  if (long < 0.01) return null;
  const front = lineFront(scale(along, 1 / long)), middle = scale(add(a, b), 0.5),
    width = Math.max(1, Math.min(40, Math.round(long / groupRules.across) + 1));
  return { places: layRanks(units, middle, front, width), front, middle };
}
/** The front of a line drawn along `dir` (a unit vector in the world): of its two normals, the one that points up the
 * screen from a line drawn left to right, so a drag from left to right faces up and one from right to left faces down. */
export function lineFront(dir: Point): Point {
  const n = point(-dir.y, dir.x), s = project(dir.x, dir.y), ns = project(n.x, n.y);
  // The screen's left-to-right drag (s) turned a quarter to face up the screen is (s.y, -s.x).
  return ns.x * s.y - ns.y * s.x >= 0 ? n : scale(n, -1);
}
const livingOf = (town: Town, ids: readonly number[]): Person[] =>
  ids.map((id) => town.person(id)).filter((p): p is Person => !!p && isSprout(p) && p.health > 0);
/** The ranks of `units` round `middle`, facing `front`, `width` to a rank: blades in front, bows behind, workers last. */
function layRanks(units: readonly Person[], middle: Point, front: Point, width: number): { unit: Person; at: Point }[] {
  const side = point(-front.y, front.x),
    ranks = [0, 1, 2].map((r) => units.filter((p) => groupRank(p) === r)).filter((rank) => rank.length),
    laid: { unit: Person; at: Point }[] = [];
  let depth = 0;
  for (const rank of ranks)
    for (let start = 0; start < rank.length; start += width) {
      const line = rank.slice(start, start + width),
        // The larger merged tiers stand as far apart as their size asks, the whole line by its largest.
        size = Math.max(...line.map((p) => groupRules.tierScale[sproutTier(p)] ?? 1)),
        spots = line.map((_, i) => add(add(middle, scale(front, -depth)), scale(side, (i - (line.length - 1) / 2) * groupRules.across * size))),
        seated = seatRank(line, spots);
      seated.forEach((unit, i) => laid.push({ unit, at: spots[i] }));
      depth += groupRules.depth * size;
    }
  return laid;
}
function placeLaid(town: Town, laid: readonly { unit: Person; at: Point }[], path: readonly Point[]): number {
  let placed = 0;
  for (const { unit, at } of laid) placed += Number(placeUnit(town, unit.id, at, path));
  return placed;
}
/** Shift + right click: a point is added to the path of every slot of the selection, which advance along it. */
export function appendPath(town: Town, ids: readonly number[], to: Point): number {
  if (!groundAt(town, to)) return 0;
  const slots = ids.map((id) => slotOf(town, id)).filter((slot): slot is Slot => !!slot);
  if (!slots.length) return 0;
  // Each keeps its place in the line: its point is the clicked one shifted as its last place is from the line's middle.
  const last = (slot: Slot) => slot.path.at(-1) ?? slot.at,
    middle = scale(slots.reduce((sum, slot) => add(sum, last(slot)), point(0, 0)), 1 / slots.length);
  let n = 0;
  for (const slot of slots) {
    const spot = groundAt(town, add(to, sub(last(slot), middle))) ?? groundAt(town, to);
    if (spot) {
      slot.path.push(spot);
      ++n;
    }
  }
  return n;
}
/** The player drags a slot's mark: it moves there (an empty one waits there for its kind). */
export function moveSlot(town: Town, slotId: number, at: Point, path: readonly Point[] = []): boolean {
  const slot = slotsOf(town).find((s) => s.id === slotId), spot = groundAt(town, at);
  if (!slot || !spot) return false;
  slot.at = spot;
  slot.placed = town.time;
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
  // The user, 2026-12-01: "And they do not go right to that place, the position that was designated." A unit the
  // player places in the night goes to its place at once and stands there, rather than resting till dawn; the rest of
  // the formation rests.
  const sinceNight = town.time - (roundOutlook(town)?.since ?? 0);
  if (slot && (battle || (slot.placed ?? -Infinity) >= sinceNight)) return holdPlace(town, p, slot);
  if (p.holding) {
    p.holding = false;
    if (p.activity === Activity.Holding) p.activity = Activity.Idle;
  }
  // Workers work by day, through the battle and through a rest day, and rest together with everyone at night, also
  // while the night's battle goes on (the user, 2026-12-01: "Just have the workers work only by day; at night they rest
  // together."). At dawn the world stands and nobody works, so waiting there gains nothing. A worker struck runs.
  // The one exception: in a new game's first night's preparation the workers work, so the first tent rises before day 1.
  const phase = dayPhase(town), byDay = phase === 'round' || phase === 'rest' || firstPreparation(town);
  if (!isFighterType(p) && !spot) return byDay ? flee(town, p) : rest(town, p, false);
  // A fighting kind, and a placed unit, rests in the calm; while there is fighting it stands about its own home.
  return rest(town, p, (inBattle(town) || phase === 'rest') && !spot);
}
/**
 * A placed unit in the battle guards its place: it stands there and takes up any foe it recognises (`fight`, the
 * common range), and comes back to its place after, or when the fight would take it farther than `guard`. With the
 * order to advance it goes from its place along its path as the day begins, fighting what it meets, and holds at the path's end;
 * hurt, it fights on (the night mends it); when the day is held it comes home with everyone.
 */
function holdPlace(town: Town, p: Person, slot: Slot): boolean {
  const spot = anchorOf(town, slot, p);
  // Within `there` a walk under way is finished, so it stands on its mark, not short of it.
  if (distance(p.position, spot) <= nightRules.there && p.moving() && p.activity === Activity.Moving) return false;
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
/**
 * A worker struck runs toward the nearest fire or home, else straight away from the raider. Null when it works on: a
 * raider only near is no reason to stop (the user, 2026-12-01: "And right now the workers aren't working...." They ran
 * from every raider within reach, and raiders hunt workers, so in the battle they ran and never worked).
 */
function flee(town: Town, p: Person): boolean | null {
  if (strikerOf(town, p) < 0) return null;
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
