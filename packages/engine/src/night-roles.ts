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
// - at night (the user, 2026-12-01: "At night just showing them resting will do.") everyone at the base is seen
//   resting at its leisure (the user, 2026-12-02: "they can just go into their home, or stay freely in an idle state.
//   They don't have to be near the campfire."; `unit-leisure.ts`): in its home, or sitting, strolling or standing about
//   it;
// - a placed unit (dragged to a spot by the player), worker or fighter, goes to its spot as the day breaks and holds
//   it, striking what comes within its reach; at night it rests at its leisure and does not work. A placed unit is
//   out of the band's share.
// The places are transient: a load forgets them.
import { free, mendIfHurt } from './after-fight';
import { hash01 } from './numeric';
import { idleAbout } from './unit-leisure';
import { swinging } from './swing';
import { strikerOf } from './worker-strikes';
import { workersFight } from './worker-self-defence';
import { distance, add, scale, sub, type Point } from './geometry';
import { creaturesNear } from './nearby-units';
import { ownHome, refuge } from './own-home';
import { Activity, type Monster, type Person } from './person';
import { battleNow } from './raid-rounds';
import { isSprout } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';
import { isFighterType, type UnitType } from './unit-types';
import { dayPhase, inBattle, roundsOn } from './battle-state';
import { arrange, formationCount, paintedKinds, unplaced } from './formation-paint';

export const nightRules = {
  /** A worker struck runs from a raider this near. */
  flee: 2.6,
  /** Tiles from its place within which a placed unit stands there. */
  there: 0.6,
  /** Tiles from its place a placed unit goes after a foe in the battle before it breaks off and comes back. */
  guard: 5,
  /** Tiles from its place within which a placed unit the guard called back takes up foes again: short of `guard`, so
   * that it does not take up the foe it left on the next tick and break off again, back and forth in place. */
  rejoin: 3.5,
  /** Tiles the raider must stand nearer a runner's goal than the runner before it turns elsewhere. */
  keepRunning: 1,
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
  unit: number;
  /** Clock time the player last placed it: one placed in the night goes to its place then, not at dawn. */
  placed?: number;
  /** Called back by its guard (`leashPlaced`) and not yet within `rejoin` of its place. */
  back?: boolean;
}
interface Formation {
  slots: Slot[];
  next: number;
  /** When the places were last checked against the kinds' counts, and the counts then. */
  filled: number;
  count?: string;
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
 * The formation's places of one kind (`formation-paint.ts`): each unit of `places` takes its place, a slot of its own
 * (marked placed now when it moved, so that in the night too it goes at once), and slots of the kind not among them go.
 */
export function setKindPlaces(town: Town, kind: UnitType, places: ReadonlyMap<number, Point>): void {
  const f = formationOf(town);
  for (const slot of f.slots.filter((s) => s.kind === kind && (s.unit < 0 || !places.has(s.unit)))) {
    f.slots.splice(f.slots.indexOf(slot), 1);
    const p = slot.unit >= 0 ? town.person(slot.unit) : undefined;
    if (p) {
      p.holding = false;
      free(town, p);
    }
  }
  for (const [id, at] of places) {
    const p = town.person(id);
    if (!p) continue;
    const slot = f.slots.find((s) => s.unit === id);
    if (slot) {
      if (distance(slot.at, at) > 0.01) [slot.at, slot.placed] = [{ ...at }, town.time];
      continue;
    }
    const made: Slot = { id: f.next++, kind, at: { ...at }, unit: -1, placed: town.time };
    f.slots.push(made);
    take(town, made, p);
  }
  ++town.changes;
}
/** True for a worker at the base with the rounds on that has no place: it never takes up a foe. */
export const shunsFights = (town: TownState, p: Person): boolean =>
  roundsOn(town) && isSprout(p) && !isFighterType(p) && !town.band.has(p.id) && !placedAt(town, p.id);
/**
 * Where a placed unit in the battle is still walking to (its place), or null once it stands there. On the way it takes
 * up only a foe lying ahead (`ahead`): the user, 2026-12-02, "if enemies are on the way (in the direction they pass),
 * they attack the enemies while forming up".
 */
export function wayTo(town: TownState, p: Person): Point | null {
  const slot = roundsOn(town) && battleNow(town) ? slotOf(town, p.id) : undefined;
  return slot && distance(p.position, slot.at) > nightRules.there ? slot.at : null;
}
/** True while a placed unit the guard called back is still coming back to its place: it takes up no foe meanwhile. */
export function comingBack(town: TownState, p: Person): boolean {
  const slot = slotOf(town, p.id);
  if (!slot?.back) return false;
  if (battleNow(town) && distance(p.position, slot.at) > nightRules.rejoin) return true;
  slot.back = false;
  return false;
}
/** True for a foe at `at` within 60 degrees of the way from `from` to `to`. */
export function ahead(from: Point, to: Point, at: Point): boolean {
  const wx = to.x - from.x, wy = to.y - from.y, fx = at.x - from.x, fy = at.y - from.y,
    lw = Math.hypot(wx, wy), lf = Math.hypot(fx, fy);
  return !lw || !lf || (wx * fx + wy * fy) / (lw * lf) >= 0.5;
}
/** True for a placed unit in the battle with the rounds on: it takes up any foe it recognises, worker or not. */
export const guards = (town: TownState, p: Person): boolean => roundsOn(town) && !!placedAt(town, p.id) && battleNow(town);
/** Once a tick: slots whose unit fell are empty, an empty slot is filled out of the battle, a placed unit's fight is
 * kept near its place, and an advance goes on from point to point. */
export function tidyPlaces(town: Town): void {
  if (paintedKinds(town).size) keepFormation(town);
  const f = formations.get(town);
  if (!f?.slots.length) return;
  const battle = roundsOn(town) && battleNow(town);
  for (const slot of f.slots) {
    const p = slot.unit >= 0 ? town.person(slot.unit) : undefined;
    if (!p || p.health <= 0) slot.unit = -1;
    else if (battle) leashPlaced(town, p, slot);
  }
}
/**
 * Once a second: a kind's count changed (a birth, a loss, a merge), its places are laid again. In the battle only a
 * newcomer lays them again, so one made in the battle joins at once (the user, 2026-12-02: "units made in battle are
 * not placed straight away") while a loss leaves its gap rather than moving the line.
 */
function keepFormation(town: Town): void {
  const f = formationOf(town);
  if (town.time - f.filled < 1) return;
  f.filled = town.time;
  const count = formationCount(town);
  if (count === f.count) return;
  if (inBattle(town) && !unplaced(town)) return;
  f.count = count;
  arrange(town);
}
/**
 * Once a tick for a tree child at the base out of a fight, before the work that follows a fight: null when none of the
 * day's and night's rules applies (the switch off, a worker with nothing near), else what `runMode` returns.
 */
export function stepNightRole(town: Town, p: Person): boolean | null {
  if (!roundsOn(town) || !isSprout(p)) return null;
  const slot = slotOf(town, p.id), spot = slot?.at, battle = battleNow(town);
  // A placed unit goes to its place as the day begins and holds it through the battle (the user, 2026-12-02: "Moving
  // into the formation: just in the morning when the battle starts"); at night it rests with everyone.
  if (slot && battle) return holdPlace(town, p, slot);
  if (p.holding) {
    p.holding = false;
    if (p.activity === Activity.Holding) p.activity = Activity.Idle;
  }
  // Workers work, and a worker struck runs. They once worked only by day; since 2026-12-02 they work at night too (the user: "And just let the units keep gathering resources during
  // the night too, the workers working."): every hour of the cycle.
  const phase = dayPhase(town);
  // With Workers fight back a struck worker stands and strikes instead (`worker-self-defence.ts`).
  if (!isFighterType(p) && !spot) return workersFight(town) ? null : flee(town, p);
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
  const spot = slot.at;
  // Within `there` a walk under way is finished, so it stands on its mark, not short of it.
  if (distance(p.position, spot) <= nightRules.there && p.moving() && p.activity === Activity.Moving) return false;
  if (distance(p.position, spot) <= nightRules.there) {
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
function leashPlaced(town: Town, p: Person, slot: Slot): void {
  const spot = slot.at;
  if (p.activity !== Activity.Fighting && p.task !== Activity.Fighting) return;
  if (distance(p.position, spot) <= nightRules.guard || swinging(p, town.time)) return;
  slot.back = true;
  p.foe = -1;
  p.ordered = p.aggressive = false;
  p.task = Activity.Idle;
  p.activity = Activity.Idle;
  p.path = [];
  // Back to its place by an order, so that it takes up no foe on the way (a fight would otherwise keep it out there).
  town.moveOrder([p.id], spot, false);
}
/**
 * A worker struck runs toward the nearest fire or home, else straight away from the raider. Null when it works on: a
 * raider only near is no reason to stop (the user, 2026-12-01: "And right now the workers aren't working...." They ran
 * from every raider within reach, and raiders hunt workers, so in the battle they ran and never worked).
 */
function flee(town: Town, p: Person): boolean | null {
  if (strikerOf(town, p) < 0) return null;
  let near: Monster | undefined;
  for (const m of creaturesNear(town, p.position, nightRules.flee))
    if (m.raider && m.health > 0 && (!near || distance(m.position, p.position) < distance(near.position, p.position))) near = m;
  if (!near) return null;
  const shelter = refuge(town, p.position),
    away = sub(p.position, near.position),
    gap = Math.max(0.01, Math.hypot(away.x, away.y)),
    shelterAway = shelter && distance(shelter.center, near.position) > distance(p.position, near.position),
    to = town.grid.nearestWalkable(shelterAway ? shelter!.door() : add(p.position, scale(away, 4 / gap)));
  // Come to the shelter it stands there: sent to its door again and again, a crowd of runners shoves itself about there.
  if (shelterAway && distance(p.position, to) <= nightRules.there) {
    if (p.activity === Activity.Moving && p.task === Activity.Idle) {
      p.path = [];
      p.activity = Activity.Idle;
    }
    return true;
  }
  // One already running keeps to where it runs unless that leads clearly toward the raider: else, as both move, the
  // choice between the shelter and the open flips each time it is looked at and the runner turns back and forth.
  if (p.moving() && p.activity === Activity.Moving && p.task === Activity.Idle &&
    (distance(p.goal, to) < 1 || distance(p.goal, near.position) > distance(p.position, near.position) - nightRules.keepRunning))
    return false;
  free(town, p);
  if (!town.walkTo(p, to)) return null;
  p.goal = { ...to };
  p.activity = Activity.Moving;
  return false;
}
/**
 * Rests at its leisure (`unit-leisure.ts`): in its home or loose about it (else about its place in the formation, else
 * where it stands), never in a ring at the fire; hurt, it mends at its home or a fire first. `atHome`, in the battle, it
 * keeps about its own home and does not go in, so that it answers the defence there. True while it stands there.
 */
function rest(town: Town, p: Person, atHome: boolean): boolean {
  if (p.task !== Activity.Idle || p.carrying > 0) free(town, p);
  const mending = mendIfHurt(town, p);
  if (mending !== null) return mending;
  const home = ownHome(town, p),
    spot = slotOf(town, p.id)?.at,
    // A placed unit rests about its place or its home by turns of its windows.
    byPlace = !atHome && !!spot && (!home || hash01(town.world.seed(), p.id, Math.floor(town.time / 60), 0x1e40) < 0.5),
    anchor = byPlace ? spot! : home?.door() ?? null;
  return idleAbout(town, p, anchor, home, !atHome && !byPlace);
}
