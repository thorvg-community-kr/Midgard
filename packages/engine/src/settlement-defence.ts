// What tree children at the base decide from the settlement's picture of its threats. The user, 2026-11-29: "I think
// enemies need to be identified in a smarter way... right now the units go back and forth too much (even when the
// seat is under attack, they move as if hesitating whether to gather resources or attack)."
//
// Engaging stays by reach (`fight-reach.ts`); knowing is the settlement's: once a tick one pass over the monsters
// finds who strikes a building or a unit at work (`pictureOf`). From it every fighting kind at the base defends the
// place struck and keeps at it until it is quiet. Every decision is kept until its goal is reached or
// clearly gone, with a margin at every edge. Not saved.
import { placedAt } from './night-roles';
import { breachedWall } from './wall-breach';
import { distance, type Point } from './geometry';
import { meleeTarget, withinWallReach } from './monster-engagement';
import { creaturesNear } from './nearby-units';
import { Activity, type Monster, type Person } from './person';
import { commonNotice, hostileFoe, strikingAt } from './fight-reach';
import { isSprout } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';
import { keepWork } from './after-fight';
import { baseWorker } from './worker-strikes';
import { defendsAt, reachFor } from './home-leash';

export const defenceRules = {
  /** Tiles from a tree child at the base within which a place struck calls it to defend. */
  answer: 16,
  /** Tiles round a place struck within which its attackers are fought. */
  ground: 5,
  /** Seconds a place must be quiet before its defenders go back to work. */
  quiet: 6,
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
    const breach = m.raider ? breachedWall(town, m) : null;
    if (breach) note(breach.id, breach.center, m);
    // Struck, or about to be: a raider on the hunt for a unit at work is an attack on it already.
    const target = meleeTarget(m),
      struck = strikingAt(m) ?? (target && distance(target.position, m.position) <= commonNotice() ? target : undefined);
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
// The fighting kinds at the base are its defenders. Workers are not: the user wrote on 2026-11-30, "Let the workers just
// work until they themselves take damage." A worker struck strikes back at who struck it (`worker-strikes.ts`).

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
// A unit with a place in the formation holds it (`formation-paint.ts`): only those without one defend round their homes.
const defends = (town: Town, p: Person): boolean =>
  isSprout(p) && !town.band.has(p.id) && !p.holding && !baseWorker(town, p) && !placedAt(town, p.id);
/**
 * Once a tick for a tree child at the base: answers a place struck within its reach of the base and keeps at it
 * until the place has been quiet a while. True while it defends, so that it takes up no work.
 */
export function stepDefence(town: Town, p: Person): boolean {
  const all = defenceOf(town);
  if (!defends(town, p)) {
    all.delete(p.id);
    return false;
  }
  const picture = pictureOf(town),
    // Nothing beyond the green is gone after, and only a place struck near its own home is its to defend (`home-leash.ts`).
    roam = reachFor(town, p),
    own = defendsAt(town, p);
  let defence = all.get(p.id);
  if (!defence) {
    let best: Attack | null = null,
      gap = defenceRules.answer;
    for (const attack of picture.attacks) {
      if ((roam && !roam(attack.at)) || (own && !own(attack.at))) continue;
      const d = distance(attack.at, p.position);
      if (d <= gap) [best, gap] = [attack, d];
    }
    if (!best) return false;
    defence = { key: best.key, at: best.at, quietSince: -Infinity };
    all.set(p.id, defence);
  }
  // A place struck off its own ground is left to the band: the defence goes no farther than the green round its home.
  const attack = picture.attacks.find((a) => a.key === defence!.key && (!roam || roam(a.at)));
  if (attack) defence.at = { ...attack.at };
  // Its attackers, else any foe on the place's ground: the nearest is fought.
  const foes = attack?.foes.filter((m) => m.health > 0 && (!roam || roam(m.position))) ?? [],
    near = foes.length ? null : hostileNear(town, defence.at, defenceRules.ground),
    targets = foes.length ? foes : near && (!roam || roam(near.position)) ? [near] : [];
  if (!targets.length) {
    if (defence.quietSince === -Infinity) defence.quietSince = town.time;
    if (town.time - defence.quietSince >= defenceRules.quiet) {
      all.delete(p.id);
      endOrder(town, p, true);
      return false;
    }
    // Quiet a moment: it stays the place's defender, answering it again at once if it is struck, but does not stand
    // idle meanwhile: it goes about what follows a fight (`after-fight.ts`).
    endOrder(town, p, false);
    return false;
  }
  defence.quietSince = -Infinity;
  const fighting = p.ordered && p.task === Activity.Fighting && targets.some((m) => m.id === p.taskSite);
  if (!fighting && p.activity !== Activity.Fighting) {
    const nearest = targets.reduce((a, b) => (distance(b.position, p.position) < distance(a.position, p.position) ? b : a));
    keepWork(town, p);
    town.orderAttack([p.id], nearest.id);
  }
  return true;
}
/**
 * Ends the defence's order to attack, leaving the unit on automatic work: its foe has fallen (or, with `always`, the
 * place has been quiet long enough). A unit still at blows with a foe of its own keeps fighting it.
 */
function endOrder(town: Town, p: Person, always: boolean): void {
  if (!p.ordered || p.task !== Activity.Fighting || p.attackPerson >= 0) return;
  const foe = town.creature(p.taskSite);
  if (!always && foe && foe.health > 0) return;
  p.ordered = p.aggressive = p.approachingOrder = false;
  p.task = Activity.Idle;
  p.taskSite = -1;
  p.autoMode = true;
  if (p.activity !== Activity.Fighting) p.foe = -1;
  if (p.activity === Activity.Holding) p.activity = Activity.Idle;
  p.scheduleAt = p.until = town.time;
}
export const defending = (town: Town, p: Person): boolean => defenceOf(town).has(p.id);

/** What a tree child is about, in one word: for measuring how steady its decisions are. */
export function decisionOf(town: Town, p: Person): string {
  if (town.band.has(p.id)) return p.activity === Activity.Fighting ? 'band-fight' : 'band';
  if (defending(town, p)) return 'defend';
  if (p.activity === Activity.Fighting) return 'fight';
  return 'work';
}
