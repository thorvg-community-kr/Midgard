// A blow is an act with phases, for Odin and every tree child (the user, 2026-11-29: "make the damage come when a
// certain point of the actual attack animation comes (and only if the enemy is within striking range at that
// moment). And make every attack animation play to the end. Otherwise, when a unit moves, it jitters back and
// forth."). A swing starts only with its target within reach; from its start to its end the unit neither moves, turns
// to another target nor starts another act; at its contact the blow lands if the target is then within reach, else it
// misses; a bow or a staff looses its shot at the contact and the shot lands a flight later. Nothing here is saved:
// a load ends every swing and every shot in flight.
import { combatItem } from './equipment';
import { distance, project, type Point } from './geometry';
import { heartQuick } from './heartening';
import { isOdin } from './odin-identity';
import { shotPace, varietyOf, varietyRules } from './kind-varieties';
import type { Monster, Person } from './person';
import { isTreeBorn, sproutCombatRules, sproutTier, tierRules } from './sprout-rules';
import type { TownState } from './town-state';

export interface Swing {
  /** Clock times of its start, its contact and its end. */
  start: number;
  contact: number;
  end: number;
  /** The creature it is aimed at, or -1. */
  foe: number;
  /** The hostile place whose structure it strikes, or -1. */
  gate: number;
  /** The ally to heal at the contact, if this is a healing cast. */
  ally?: number;
  /** A shot: loosed at the contact, it lands a flight later. */
  ranged: boolean;
  /** Undecided until the contact; then whether it landed (or was loosed). */
  landed: boolean | null;
  /** Cut short by the player's walk: when, and where it would have ended. Its `end` is then the cut. */
  cut?: { at: number; end: number };
  /** A merged unit's skill (`kind-skills.ts`), which lands at the contact in place of a blow. */
  skill?: string;
  /** A skald's song (`skald-song.ts`), which lands at the contact in place of a blow. */
  song?: true;
}
/** A shot in flight from its loose to the moment it lands. */
export interface Shot {
  shooter: Person;
  foe: number;
  from: Point;
  /** Where its mark stood when it was loosed: where it lands if the mark falls meanwhile. */
  to: Point;
  loosed: number;
  lands: number;
}
interface Tally {
  hits: number;
  whiffs: number;
  cut: number;
}
export const swingRules = {
  /** Seconds between the starts of two blows; a swing never lasts longer. It was 1 until the user wrote, on 2026-12-05,
   * "The battle still seems to lack a sense of speed.": each blow is as much lighter (`blowTempo`), so a second's harm
   * is unchanged. */
  interval: 0.75,
  /** Tiles beyond its reach at which a target still takes the blow at its contact: the fight's own margin
   * (`noticeRules.margin` in `fight-reach.ts`, which this module does not import: it sits low in the engine's imports). */
  margin: 0.25,
  /** The world ticks this many times a second: a contact falls on a tick, so the blow lands on its drawn contact. */
  tick: 60,
  /** Odin's spear thrust: short, so the player's walk waits for it no longer than a breath. */
  odin: { length: 0.45, contact: 0.55 },
  /** Bare hands: a quick cut. */
  bare: { length: 0.45, contact: 0.58 },
  /**
   * Each held shape's swing, in seconds, and the share of it at which it lands: the authored contact key of the
   * clip it plays (`sprout-metadata.json`: cut 0.58, axe 0.62, thrust 0.48, maul 0.67, bow 0.63, pick 0.61, hammer
   * 0.56; a staff casts with the thrust's timing). The longest is the maul's 0.65 s.
   */
  shapes: {
    sword: { length: 0.5, contact: 0.58 },
    knife: { length: 0.45, contact: 0.58 },
    sickle: { length: 0.45, contact: 0.58 },
    saw: { length: 0.5, contact: 0.58 },
    axe: { length: 0.55, contact: 0.62 },
    spear: { length: 0.5, contact: 0.48 },
    mace: { length: 0.65, contact: 0.67 },
    bow: { length: 0.6, contact: 0.63 },
    staff: { length: 0.55, contact: 0.48 },
    pickaxe: { length: 0.55, contact: 0.61 },
    hammer: { length: 0.5, contact: 0.56 },
    shovel: { length: 0.5, contact: 0.56 },
    hoe: { length: 0.5, contact: 0.56 },
  } as Record<string, { length: number; contact: number }>,
  /** A shot flies this many pixels a second over the drawn ground, and never shorter or longer than these. */
  shotSpeed: 425,
  shotShortest: 0.18,
  shotLongest: 0.56,
};
/** How long `p`'s swing lasts and where in it the blow lands, by what it holds. */
export function swingShape(p: Person): { length: number; contact: number } {
  if (isOdin(p)) return swingRules.odin;
  const visual = combatItem(p)?.visual;
  return (visual && swingRules.shapes[visual]) || swingRules.bare;
}
/** A lightning mage casts quicker (`kind-varieties.ts`); `town` names its variety. */
const varietyQuick = (town: TownState | undefined, p: Person): number =>
  town && isTreeBorn(p) && combatItem(p)?.visual === 'staff' && varietyOf(town, p) === 'lightning' ? varietyRules.lightning.quick : 1;
const swingSpeed = (p: Person, town?: TownState): number =>
  varietyQuick(town, p) * heartQuick(p) * (p.boost?.quick ?? 1) * (p.unitStats?.quick ?? 1) * (isTreeBorn(p) && combatItem(p)?.visual === 'sword' ? sproutCombatRules.swordSpeed : 1) * (isTreeBorn(p) && combatItem(p)?.visual === 'mace' ? sproutCombatRules.maceSpeed : 1) * (1 + tierRules.speed * (sproutTier(p) - 1));
/** A blow's share against one of the old one-second rhythm, so that quicker blows strike no harder a second. */
export const blowTempo = (): number => swingRules.interval;
export const swingInterval = (p: Person, town?: TownState): number => swingRules.interval / swingSpeed(p, town);
/** Round an authored action offset to the next simulation frame. */
export const actionTick = (seconds: number): number => Math.ceil(seconds * swingRules.tick - 1e-6) / swingRules.tick;
const shots = new WeakMap<TownState, Shot[]>();
const tallies = new WeakMap<TownState, Tally>();
/** The shots in flight, for the picture. */
export const shotsInFlight = (town: TownState): readonly Shot[] => shots.get(town) ?? [];
/** How many swings landed, missed and were cut since the town was made; for the studies. */
export function swingTally(town: TownState): Tally {
  let tally = tallies.get(town);
  if (!tally) tallies.set(town, (tally = { hits: 0, whiffs: 0, cut: 0 }));
  return tally;
}
/** `p` is in the middle of a swing. */
export const swinging = (p: Person, now: number): boolean => !!p.swing && now < p.swing.end - 1e-6;
/** Starts an attack or healing cast at a target the caller has checked is within reach. */
export function beginSwing(town: TownState, p: Person, at: { foe?: Monster; gate?: number; ally?: Person; song?: true }, ranged: boolean): void {
  const shape = swingShape(p), speed = swingSpeed(p, town),
    length = Math.min(shape.length, swingRules.interval) / speed,
    start = town.time;
  p.swing = {
    start,
    contact: start + actionTick(length * shape.contact),
    end: start + actionTick(length),
    foe: at.foe?.id ?? -1,
    gate: at.gate ?? -1,
    ally: at.ally?.id,
    ranged,
    landed: null,
    ...(at.song ? { song: true as const } : {}),
  };
  // A mend or a song keeps its own cooldown (`sprout-healing.ts`, `skald-song.ts`); the next blow waits as after any.
  p.ready = start + swingRules.interval / speed;
}
/** Seconds a shot flies from `from` to `to`: its way over the drawn ground at the shot's pace, `pace` times an arrow's
 * (its shortest and longest flights by the same share). */
export function shotFlight(from: Point, to: Point, pace = 1): number {
  const a = project(from.x, from.y),
    b = project(to.x, to.y);
  return Math.min(swingRules.shotLongest / pace, Math.max(swingRules.shotShortest / pace, Math.hypot(b.x - a.x, b.y - a.y) / (swingRules.shotSpeed * pace)));
}
export interface SwingTown extends TownState {
  creatureTarget(id: number): Monster | null;
  strike(p: Person, foe: Monster, from?: Point): void;
}
/**
 * Plays `p`'s swing on: at its contact the blow lands or misses (`land`), at its end the unit is free again. True
 * while the swing lasts: the caller then leaves the unit be for this tick (no step, no turn, no other act).
 */
export function stepSwing(town: SwingTown, p: Person, land: (p: Person, swing: Swing) => boolean): boolean {
  const s = p.swing;
  if (!s || town.time >= s.end - 1e-6 && s.landed !== null) return false;
  if (p.health <= 0 || p.downedAt >= 0 || p.inside) {
    if (s.landed === null) ++swingTally(town).cut;
    p.swing = null;
    return false;
  }
  if (s.landed === null && town.time >= s.contact - 1e-6) {
    s.landed = land(p, s);
    ++swingTally(town)[s.landed ? 'hits' : 'whiffs'];
  }
  return town.time < s.end - 1e-6;
}
/** Whether a creature can still take a blow from `p` at the contact: alive, out, and within reach and the margin. */
export function withinBlow(p: Person, foe: Monster | null, reach: number): foe is Monster {
  return !!foe && foe.health > 0 && distance(p.position, foe.position) <= reach + swingRules.margin;
}
/** Looses `p`'s shot at `foe`: it lands a flight later, at its variety's pace (`shotPace`). */
export function looseShot(town: TownState, p: Person, foe: Monster): void {
  let list = shots.get(town);
  if (!list) shots.set(town, (list = []));
  const flight = shotFlight(p.position, foe.position, shotPace(town, p));
  list.push({ shooter: p, foe: foe.id, from: { ...p.position }, to: { ...foe.position }, loosed: town.time, lands: town.time + actionTick(flight) });
}
/**
 * Lands the shots whose flight is over: on their mark wherever it now stands, while it lives and is out; else on
 * what `instead` finds where it was going, if anything.
 */
export function landShots(town: SwingTown, instead?: (shot: Shot) => Monster | null): void {
  const list = shots.get(town);
  if (!list?.length) return;
  let kept = 0;
  for (const shot of list) {
    if (town.time < shot.lands - 1e-6) {
      list[kept++] = shot;
      continue;
    }
    const foe = town.creatureTarget(shot.foe),
      mark = foe && foe.health > 0 ? foe : (instead?.(shot) ?? null);
    if (mark) town.strike(shot.shooter, mark, shot.from);
  }
  list.length = kept;
}
/**
 * The player's input cuts Odin's swing at once (the user, 2026-11-30: "an animation plays to its end before moving, but
 * the player's input is an exception (for Odin only)"): a blow whose contact has not come does not land, one that has
 * landed stays landed, and he is free on this very tick. Tree children and monsters keep the rule.
 */
export function cutSwing(town: TownState, p: Person): void {
  const s = p.swing;
  if (!s || town.time >= s.end - 1e-6) return;
  if (s.landed === null) {
    s.landed = false;
    ++swingTally(town).cut;
  }
  s.cut = { at: town.time, end: s.end };
  s.end = town.time;
}
