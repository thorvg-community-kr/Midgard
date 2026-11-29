// What tree children at the base decide from the settlement's picture of its threats. The user, 2026-11-29: "I think
// enemies need to be identified in a smarter way... right now the units go back and forth too much (even when the
// seat is under attack, they move as if hesitating whether to gather resources or attack)."
//
// Engaging stays by reach (`fight-reach.ts`); knowing is the settlement's: once a tick one pass over the monsters
// finds who strikes a building or a unit at work (`pictureOf`). From it the fighting kinds at the base defend the
// place struck and keep at it until it is quiet, and workers keep away from a known threat instead of walking back
// into it. Every decision is kept until its goal is reached or clearly gone, with a margin at every edge. Not saved.
import { add, distance, normalized, point, scale, sub, type Point } from './geometry';
import { meleeTarget, withinWallReach } from './monster-engagement';
import { creaturesNear } from './nearby-units';
import { Activity, type Monster, type Person } from './person';
import { hostileFoe, monsterNotice, strikingAt } from './fight-reach';
import { isFighterType } from './unit-types';
import { isSprout } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';

export const defenceRules = {
  /** Tiles from a fighting kind at the base within which a place struck calls it to defend. */
  answer: 16,
  /** Tiles round a place struck within which its attackers are fought. */
  ground: 5,
  /** Seconds a place must be quiet before its defenders go back to work. */
  quiet: 6,
  /**
   * Tiles within which a raider that has picked a worker as its target sends it aside. Only one coming at it: the user
   * wrote, "There are still cases where the units idle; they stop." A raider passing by, standing near, or busy at a
   * wall or on someone else does not send a working unit into shelter.
   */
  closing: 2.5,
  /**
   * Seconds the worker's immediate ground must stay clear before it leaves shelter, and its minimum time in shelter.
   */
  calm: 2,
  least: 2,
  /** Tiles a worker steps away from the foe: each from where it stands, so that nobody huddles. */
  away: 4,
  /** Tiles round a store, or round Odin, within which a raider makes a delivery there unsafe. */
  raided: 3,
};
/** Where a place is struck: a building raiders tear at, or a unit at work a monster strikes. */
export interface Attack {
  /** The building's id, or minus one and the unit's id for a unit (`-1 - id`). */
  key: number;
  at: Point;
  foes: Monster[];
}
interface Picture {
  time: number;
  attacks: Attack[];
}
const pictures = new WeakMap<TownState, Picture>();
/** Once a tick: every place struck and who strikes it. One pass over the monsters. */
export function pictureOf(town: Town): Picture {
  const known = pictures.get(town);
  if (known && known.time === town.time) return known;
  const byKey = new Map<number, Attack>();
  const note = (key: number, at: Point, m: Monster) => {
    const attack = byKey.get(key);
    if (attack) attack.foes.push(m);
    else byKey.set(key, { key, at: { ...at }, foes: [m] });
  };
  for (const m of town.beasts) {
    if (!hostileFoe(m)) continue;
    const prey = m.raider ? town.building(m.prey) : null;
    if (prey && withinWallReach(prey.footprint(), m.position)) note(prey.id, prey.center, m);
    const struck = strikingAt(m);
    if (struck && isSprout(struck) && !town.band.has(struck.id)) note(-1 - struck.id, struck.position, m);
  }
  const picture = { time: town.time, attacks: [...byKey.values()] };
  pictures.set(town, picture);
  return picture;
}
const hostileNear = (town: Town, at: Point, reach: number): Monster | null => {
  let best: Monster | null = null,
    gap = Infinity;
  for (const m of creaturesNear(town, at, reach)) {
    if (!hostileFoe(m) || !(m.raider || m.angry)) continue;
    const d = distance(m.position, at);
    if (d <= reach && d < gap) [best, gap] = [m, d];
  }
  return best;
};
/** The nearest raider coming at `p`: striking it, or closing on it as its target. Null with none. */
function comingAt(town: Town, p: Person): Monster | null {
  let best: Monster | null = null,
    gap = Infinity;
  for (const m of creaturesNear(town, p.position, defenceRules.closing)) {
    if (!hostileFoe(m) || !(m.raider || m.angry)) continue;
    const d = distance(m.position, p.position);
    if ((strikingAt(m) === p || (meleeTarget(m) === p && d <= defenceRules.closing)) && d < gap) [best, gap] = [m, d];
  }
  return best;
}
/** True when a raider stands within `defenceRules.raided` of `at`: a store or Odin there is no safe place to bring a load. */
export function raidedAt(town: TownState, at: Point): boolean {
  for (const m of creaturesNear(town, at, defenceRules.raided))
    if (hostileFoe(m) && (m.raider || m.angry) && distance(m.position, at) <= defenceRules.raided) return true;
  return false;
}

// Fighting kinds at the base: defenders.

interface Defence {
  key: number;
  at: Point;
  quietSince: number;
}
const defences = new WeakMap<TownState, Map<number, Defence>>();
const defenceOf = (town: Town): Map<number, Defence> => {
  let map = defences.get(town);
  if (!map) defences.set(town, (map = new Map()));
  return map;
};
/** True for a tree child that defends the base: a fighting kind not of the band nor posted. */
const defends = (town: Town, p: Person): boolean => isFighterType(p) && !town.band.has(p.id) && !p.holding;
/**
 * Once a tick for a fighting kind at the base: answers a place struck within its reach of the base and keeps at it
 * until the place has been quiet a while. True while it defends, so that it takes up no work.
 */
export function stepDefence(town: Town, p: Person): boolean {
  const all = defenceOf(town);
  if (!defends(town, p)) {
    all.delete(p.id);
    return false;
  }
  const picture = pictureOf(town);
  let defence = all.get(p.id);
  if (!defence) {
    let best: Attack | null = null,
      gap = defenceRules.answer;
    for (const attack of picture.attacks) {
      const d = distance(attack.at, p.position);
      if (d <= gap) [best, gap] = [attack, d];
    }
    if (!best) return false;
    defence = { key: best.key, at: best.at, quietSince: -Infinity };
    all.set(p.id, defence);
  }
  const attack = picture.attacks.find((a) => a.key === defence!.key);
  if (attack) defence.at = { ...attack.at };
  // Its attackers, else any foe on the place's ground: the nearest is fought.
  const foes = attack?.foes.filter((m) => m.health > 0) ?? [],
    near = foes.length ? null : hostileNear(town, defence.at, defenceRules.ground),
    targets = foes.length ? foes : near ? [near] : [];
  if (!targets.length) {
    if (defence.quietSince === -Infinity) defence.quietSince = town.time;
    if (town.time - defence.quietSince >= defenceRules.quiet) {
      all.delete(p.id);
      if (p.ordered && p.task === Activity.Fighting) town.orderStop([p.id]);
      p.scheduleAt = p.until = town.time;
      return false;
    }
    // Quiet a moment: it stands where it is, ready.
    if (!p.ordered && p.activity !== Activity.Fighting) {
      p.path = [];
      p.activity = Activity.Idle;
    }
    return true;
  }
  defence.quietSince = -Infinity;
  const fighting = p.ordered && p.task === Activity.Fighting && targets.some((m) => m.id === p.taskSite);
  if (!fighting && p.activity !== Activity.Fighting) {
    const nearest = targets.reduce((a, b) => (distance(b.position, p.position) < distance(a.position, p.position) ? b : a));
    town.orderAttack([p.id], nearest.id);
  }
  return true;
}
export const defending = (town: Town, p: Person): boolean => defenceOf(town).has(p.id);

// Workers: they keep away from a known threat.

interface Shelter {
  at: Point;
  from: Point;
  threat: Monster;
  since: number;
  clearSince: number;
}
const shelters = new WeakMap<TownState, Map<number, Shelter>>();
const shelterOf = (town: Town): Map<number, Shelter> => {
  let map = shelters.get(town);
  if (!map) shelters.set(town, (map = new Map()));
  return map;
};
/** Who keeps away from a foe rather than meet it: a worker at the base. The one place to say it. */
export function keepsAway(town: Town, p: Person): boolean {
  return isSprout(p) && !isFighterType(p) && !town.band.has(p.id) && !p.holding;
}
/** A safe place for `p` from `threat`: a few steps straight away from it, from where `p` stands. */
function safePlace(town: Town, p: Person, threat: Monster): Point {
  const away = normalized(sub(p.position, threat.position)),
    to = add(p.position, scale(away.x || away.y ? away : point(1, 0), defenceRules.away));
  return town.grid.walkable(to) && town.grid.clear(p.position, to, Infinity, true) ? to : town.grid.nearestWalkable(to);
}
/**
 * Once a tick for a worker at the base (after its flight, if it runs): a raider coming at it (`comingAt`) sends it a
 * few steps away. It goes back to work once it can return safely. True while it shelters.
 */
export function stepShelter(town: Town, p: Person, dt: number): boolean {
  const all = shelterOf(town);
  if (!keepsAway(town, p)) {
    all.delete(p.id);
    return false;
  }
  const threat = comingAt(town, p);
  let shelter = all.get(p.id);
  if (!shelter) {
    if (!threat) return false;
    shelter = { at: safePlace(town, p, threat), from: { ...p.position }, threat, since: town.time, clearSince: -Infinity };
    all.set(p.id, shelter);
    // What it was about is left; what it carries stays with it.
    p.task = Activity.Idle;
    p.tree = p.target = p.taskSite = -1;
    p.ordered = false;
    p.path = [];
  }
  // The raider may change targets while it can still reach the ground the worker left.
  if (threat) shelter.threat = threat;
  const groundThreatened = hostileFoe(shelter.threat) &&
    distance(shelter.from, shelter.threat.position) <= Math.max(defenceRules.closing, monsterNotice(shelter.threat));
  if (threat || groundThreatened || hostileNear(town, p.position, defenceRules.closing)) shelter.clearSince = -Infinity;
  else if (shelter.clearSince === -Infinity) shelter.clearSince = town.time;
  const calm = shelter.clearSince !== -Infinity && town.time - shelter.clearSince >= defenceRules.calm;
  if (town.time - shelter.since >= defenceRules.least && calm) {
    all.delete(p.id);
    p.path = [];
    p.activity = Activity.Idle;
    p.scheduleAt = p.until = town.time;
    return false;
  }
  // Still coming: a few steps on, away from it.
  if (threat && distance(threat.position, shelter.at) < defenceRules.closing) shelter.at = safePlace(town, p, threat);
  if (distance(p.position, shelter.at) > 0.6) {
    if (!p.path.length || distance(p.path[p.path.length - 1], shelter.at) > 0.5) {
      if (town.grid.clear(p.position, shelter.at, Infinity, true)) p.path = [{ ...shelter.at }];
      else if (!town.walkTo(p, shelter.at)) p.path = [];
    }
    p.activity = p.path.length ? Activity.Moving : Activity.Idle;
    if (p.path.length) town.walk(p, dt);
  } else {
    p.path = [];
    p.activity = Activity.Idle;
  }
  return true;
}
export const sheltering = (town: Town, p: Person): boolean => shelterOf(town).has(p.id);

/** What a tree child is about, in one word: for measuring how steady its decisions are. */
export function decisionOf(town: Town, p: Person): string {
  if (town.band.has(p.id)) return p.activity === Activity.Fighting ? 'band-fight' : 'band';
  if (town.behaviour.flights.has(p.id)) return 'flee';
  if (defending(town, p)) return 'defend';
  if (sheltering(town, p)) return 'shelter';
  if (p.activity === Activity.Fighting) return 'fight';
  return 'work';
}
