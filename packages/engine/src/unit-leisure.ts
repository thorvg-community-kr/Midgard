// What a tree child does with nothing to do. The user, 2026-12-02: "And when the units have nothing to do, they can just
// go into their home, or stay freely in an idle state. They don't have to be near the campfire." So an idle tree child
// no longer rings the fire: for a while (a window of its own, from `hash01` of the seed, its id and the window) it goes
// into its own home, sits on the ground, strolls a few tiles or stands at ease, about its home (or where it stood when
// the window began, without one). A choice is held to the window's end, and one inside stays in across windows that
// choose the same, so nobody flips. Out again at once when it is needed: a foe near its home, a place struck it
// defends, an order, the band, its place in the battle, or the day's phase turning. Nothing here is saved: a load puts
// whoever was inside at its door (`save-game.ts`).
import { dayPhase, type DayPhase } from './battle-state';
import { hostileFoe } from './fight-reach';
import { add, distance, point, rotated, type Point } from './geometry';
import { homeLeashRules, reachFor } from './home-leash';
import { creaturesNear } from './nearby-units';
import { hash01 } from './numeric';
import { ownHome, standingBuilding } from './own-home';
import { Activity, type Person } from './person';
import { bounded, playArea } from './play-area';
import { battleNow } from './raid-rounds';
import { isFighterType } from './unit-types';
import { enter } from './town-residents';
import type { Building } from './town-models';
import type { Town } from './town';
import type { TownState } from './town-state';
import { slotOf } from './night-roles';
import { pictureOf } from './settlement-defence';

export const leisureRules = {
  /** Seconds a choice is held, the least and the most: a fighting kind's, a worker's (work may come for it sooner). */
  window: [12, 22] as const,
  workerWindow: [6, 12] as const,
  /** Shares of the choices with a home to go into: in, sit, stroll (the rest stand). */
  enter: 0.4,
  sit: 0.2,
  stroll: 0.25,
  /** Without a home to go into. */
  looseSit: 0.3,
  looseStroll: 0.4,
  /** Tiles a stroll goes from its anchor, the least and the most. */
  strollFrom: 1.5,
  strollTo: 3.5,
  /** Tiles from its anchor within which it idles where it is. */
  leash: 4.5,
  /** Tiles from the spot within which it is there. */
  there: 0.5,
  /** Tiles round it within which a tree child with nothing to do looks for something to gather before its leisure. */
  seek: 12,
  /** Tiles from the nearest fire or home within which one without a home idles where it stands. */
  settlement: 6,
  /** Tiles from its home's door within which a foe brings it out. */
  wake: 9,
};
type Choice = 'in' | 'sit' | 'stroll' | 'stand';
interface Leisure {
  window: number;
  choice: Choice;
  anchor: Point;
  spot: Point;
  home: number;
  phase: DayPhase | undefined;
  /** The window in which it was brought out of its home: it goes in no more in that window. */
  woken: number;
}
const states = new WeakMap<TownState, Map<number, Leisure>>();
const stateOf = (town: TownState): Map<number, Leisure> => {
  let s = states.get(town);
  if (!s) states.set(town, (s = new Map()));
  return s;
};
/** The window `p` is in now and when it ends. */
function windowOf(town: TownState, p: Person): { index: number; ends: number } {
  const seed = town.world.seed(),
    [least, most] = isFighterType(p) ? leisureRules.window : leisureRules.workerWindow,
    length = least + (most - least) * hash01(seed, p.id, 0x1e15),
    offset = length * hash01(seed, p.id, 0x1e16),
    index = Math.floor((town.time + offset) / length);
  return { index, ends: (index + 1) * length - offset };
}
function choose(town: TownState, p: Person, index: number, canEnter: boolean): Choice {
  const r = hash01(town.world.seed(), p.id, index, 0x1e17);
  if (canEnter) {
    if (r < leisureRules.enter) return 'in';
    if (r < leisureRules.enter + leisureRules.sit) return 'sit';
    return r < leisureRules.enter + leisureRules.sit + leisureRules.stroll ? 'stroll' : 'stand';
  }
  if (r < leisureRules.looseSit) return 'sit';
  return r < leisureRules.looseSit + leisureRules.looseStroll ? 'stroll' : 'stand';
}
/** A spot `from` to `to` tiles from the anchor that it may walk to: on its ground, never toward the way in. */
function spotNear(town: Town, p: Person, anchor: Point, index: number, from: number, to: number): Point | null {
  const seed = town.world.seed(),
    roam = reachFor(town, p),
    area = bounded(town) ? playArea(town.world) : null,
    gate = area && area.way >= 0 ? area.entries[area.way].gate : null;
  for (let attempt = 0; attempt < 5; ++attempt) {
    const turn = hash01(seed, p.id, index, 0x1e18 + attempt) * Math.PI * 2,
      reach = from + (to - from) * hash01(seed, p.id, index, 0x1e28 + attempt),
      at = town.grid.nearestWalkable(add(anchor, rotated(point(reach, 0), turn)));
    if (roam && !roam(at)) continue;
    if (gate && distance(at, gate) < distance(anchor, gate) - 0.5) continue;
    if (!town.grid.sharesLand(p.position, at)) continue;
    return at;
  }
  return null;
}
function settle(town: Town, p: Person, leisure: Leisure, index: number, home: Building | null): void {
  const anchor = leisure.anchor;
  if (leisure.choice === 'in' && home) {
    leisure.spot = home.door();
    return;
  }
  if (leisure.choice === 'stroll') {
    const at = spotNear(town, p, anchor, index, leisureRules.strollFrom, leisureRules.strollTo);
    if (at) {
      leisure.spot = at;
      return;
    }
    leisure.choice = 'stand';
  }
  // Sit or stand where it is, while that is about its anchor; else a little way from it.
  leisure.spot = distance(p.position, anchor) <= leisureRules.leash ? { ...p.position } : spotNear(town, p, anchor, index, 0.8, 2.5) ?? { ...anchor };
}
/**
 * Idles about `anchor` (where it stands as the window begins when null), going into `home` now and then when `canEnter`.
 * True while it stands, sits or is inside; false while it walks.
 */
export function idleAbout(town: Town, p: Person, anchor: Point | null, home: Building | null, canEnter: boolean): boolean {
  const all = stateOf(town),
    { index } = windowOf(town, p),
    phase = dayPhase(town);
  let leisure = all.get(p.id);
  const homeId = home?.id ?? -1;
  if (!leisure || leisure.window !== index || leisure.home !== homeId || leisure.phase !== phase ||
    (anchor && distance(anchor, leisure.anchor) > 1)) {
    const woken = leisure?.woken ?? -1,
      mayEnter = canEnter && !!home && woken !== index;
    leisure = { window: index, choice: choose(town, p, index, mayEnter), anchor: anchor ? { ...anchor } : { ...p.position }, spot: p.position, home: homeId, phase, woken };
    settle(town, p, leisure, index, mayEnter ? home : null);
    all.set(p.id, leisure);
  }
  if (leisure.choice === 'in' && !canEnter) {
    leisure.choice = 'stand';
    settle(town, p, leisure, index, null);
  }
  if (distance(p.position, leisure.spot) > leisureRules.there) {
    if (p.moving() && p.activity === Activity.Moving && distance(p.goal, leisure.spot) < 0.1) return false;
    if (town.walkTo(p, leisure.spot)) {
      p.goal = { ...leisure.spot };
      p.activity = Activity.Moving;
      return false;
    }
    // No way there: it idles where it stands.
    leisure.choice = leisure.choice === 'in' ? 'stand' : leisure.choice;
    leisure.spot = { ...p.position };
  }
  p.path = [];
  p.activity = Activity.Idle;
  if (leisure.choice === 'in' && home) enter(p, home.threshold());
  return true;
}
/** Where a tree child sitting on the ground at its leisure looks, or null when it is not sitting. */
export function sitsIdle(town: TownState, p: Person): Point | null {
  const leisure = states.get(town)?.get(p.id);
  if (!leisure || leisure.choice !== 'sit' || p.moving() || p.activity !== Activity.Idle || p.task !== Activity.Idle ||
    p.inside || distance(p.position, leisure.spot) > leisureRules.there || windowOf(town, p).index !== leisure.window) return null;
  const turn = hash01(town.world.seed(), p.id, leisure.window, 0x1e38) * Math.PI * 2;
  return add(p.position, rotated(point(1, 0), turn));
}
/** True while something calls a tree child at its leisure inside its home out again. */
function called(town: Town, p: Person, home: Building): boolean {
  if (p.ordered || town.band.has(p.id) || p.health <= 0) return true;
  if (slotOf(town, p.id) && battleNow(town)) return true;
  const door = home.door();
  if (creaturesNear(town, door, leisureRules.wake).some((m) => hostileFoe(m) && distance(m.position, door) <= leisureRules.wake)) return true;
  return isFighterType(p) && pictureOf(town).attacks.some((a) => distance(a.at, door) <= homeLeashRules.defend);
}
/**
 * Once a tick for a tree child inside a home: true while it stays in. Brought out, it steps out of the door (the
 * doorway's walk) and goes about whatever needs it; it goes in no more in this window.
 */
export function stayInside(town: Town, p: Person): boolean {
  const all = stateOf(town),
    leisure = all.get(p.id),
    home = leisure ? town.building(leisure.home) : undefined,
    { index } = windowOf(town, p);
  let stays = !!leisure && leisure.choice === 'in' && !!home && standingBuilding(town, home) && ownHome(town, p)?.id === home.id &&
    leisure.phase === dayPhase(town) && !called(town, p, home);
  // A new window that chooses the same keeps it in.
  if (stays && leisure!.window !== index) {
    if (choose(town, p, index, true) === 'in') leisure!.window = index;
    else stays = false;
  }
  if (stays) return true;
  p.inside = false;
  p.path = [];
  p.activity = Activity.Idle;
  p.until = p.scheduleAt = town.time;
  if (leisure) {
    leisure.woken = index;
    leisure.window = -1;
  }
  return false;
}
/** Forgets units that are gone. */
export function tidyLeisure(town: TownState): void {
  const all = states.get(town);
  if (!all?.size) return;
  for (const id of all.keys()) if ((town.person(id)?.health ?? 0) <= 0) all.delete(id);
}
