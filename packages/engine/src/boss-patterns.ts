// Each boss's own moves. The user, 2026-12-02: "The bosses' patterns seem too monotonous. All of them doing the same
// slam... For example striking with a hammer, charging, breathing fire, spraying frost. And the giants: pulling up a tree
// and attacking with the tree, or picking up a rock and throwing the rock. And wasn't there a skeleton boss too? The
// skeleton boss summons skeleton soldiers, and so on."
//
// So every boss has two or three patterns of its own (`kindPatterns`), taken in turn and skipped when the moment does
// not suit one (Odin too near for a charge, too far for a hammer, no tree to pull up). Each lays its marks first
// (`danger-marks.ts`: a round, a sector for a cone, a wedge or a sweep, a band for a line), which fill while the boss
// winds up, and strikes exactly what stands inside them when they land (`insideShape`), so moving out answers it, and the
// tree children step out of every one as of the slam. A boss walks on toward Odin between patterns (and through those
// that do not root it: Surtr's rain, a rock in flight). Damage is the slam's (`bossRules`: Odin's share growing with the
// boss's number, a tree child's before its vitality) times the pattern's `power`. Deterministic (`hash01` of the seed and
// the boss's id, the boss's own clock); nothing is saved: a load starts a boss's patterns afresh, and what it summoned
// is then a plain raider.
import { CombatCue, MonsterRank } from './combat-events';
import { pushAway } from './combat-shove';
import { spendHornGuard } from './aesir-guard';
import { insideShape, noteMark, round, shapeMiddle, shapeReach, type MarkShape } from './danger-marks';
import { closestOnSegment, distance, point, type Point } from './geometry';
import { belongsToFaction } from './faction';
import { sourceGone } from './harvest-trips';
import { deposit, position as rockPosition } from './mining';
import { planRaiderApproach } from './monster-navigation';
import { rankMonster } from './monster-ranks';
import { f32 as f, hash01 } from './numeric';
import { odinOf } from './odin-identity';
import { bounded, inPlay } from './play-area';
import { Calling, Monster, type Person } from './person';
import { hardnessNow, outsideCap, siegeRaids } from './raid-progression';
import { StrikeKind } from './strike-kind';
import { beginBossMotion } from './boss-motion';
import { wreckIn, wreckRules } from './boss-wreck';
import { stormBeat, stormBolts, stormRules, stormSpot, stormTimes } from './boss-storm';
import { treePosition } from './world-map';
import { Terrain } from './world-types';
import { bossNumber, bossRules, isRimeGiant } from './boss-raids';
import { dressForStep, familyOf, FoeBody, foeLook, lookOf, stepsOn, strikeWithFamily } from './campaign-steps';
import { strikeBuilding, type CombatTown } from './town-monsters';
import type { Building } from './town-models';
import type { TownState } from './town-state';

export enum BossKind {
  Fragment,
  RimeGiant,
  /** The frost giant lord. */
  Lord,
  /** The skeleton king. */
  King,
  /** The fire giant captain. */
  Captain,
  Surtr,
}
/** Which boss `beast` is, by its number and the campaign's looks: the same for the engine and the picture. */
export function bossKind(town: TownState, beast: Monster): BossKind {
  if (stepsOn()) {
    const body = foeLook(town, beast).body;
    if (body === FoeBody.Lord) return BossKind.Lord;
    if (body === FoeBody.King) return BossKind.King;
    if (body === FoeBody.Captain) return BossKind.Captain;
    if (body === FoeBody.Surtr) return BossKind.Surtr;
  }
  return isRimeGiant(beast) ? BossKind.RimeGiant : BossKind.Fragment;
}
export type PatternId =
  | 'slam' | 'hammer' | 'shockwave'
  | 'uproot' | 'throw'
  | 'breath' | 'shards'
  | 'graves' | 'charge' | 'axe' | 'lunge'
  | 'firebreath' | 'boulder'
  | 'sweep' | 'rain' | 'pillars' | 'eruption' | 'roar' | 'storm';
/** Each boss's patterns, in the order they come round. Surtr's line of fire keeps its own clock (`surtrLine`) and his
 * eruption comes once, below a third of his health. */
export const kindPatterns: Readonly<Record<BossKind, readonly PatternId[]>> = {
  [BossKind.Fragment]: ['slam', 'hammer', 'storm', 'shockwave'],
  [BossKind.RimeGiant]: ['throw', 'storm', 'uproot', 'slam'],
  [BossKind.Lord]: ['breath', 'lunge', 'shards', 'slam'],
  [BossKind.King]: ['charge', 'graves', 'axe'],
  [BossKind.Captain]: ['charge', 'firebreath', 'boulder'],
  [BossKind.Surtr]: ['sweep', 'rain', 'pillars'],
};
/** The heavy patterns each boss keeps for its second phase, from half its health (the user, 2026-12-02: "Make skills
 * like the meteor be used when health is at the middle, with a phase-two feel"): the captain's boulders come in a
 * volley and the lord's shards in a wider fan there, so theirs are in both. */
export const phaseTwoOnly: Readonly<Record<BossKind, readonly PatternId[]>> = {
  [BossKind.Fragment]: ['shockwave'],
  [BossKind.RimeGiant]: ['uproot'],
  [BossKind.Lord]: ['shards'],
  [BossKind.King]: ['graves'],
  [BossKind.Captain]: [],
  [BossKind.Surtr]: ['rain', 'pillars'],
};
/** Phase two: from this share of its health, after a roar of `roar` seconds; its patterns come `pause` apart. */
export const phaseRules = { at: 0.5, roar: 1.3, pause: 5, volley: 3, fan: 7, fanSpread: 0.78 };
/** True once `beast` is in its second phase: derived from its health, so a load knows it. */
export const phaseTwo = (beast: Monster): boolean => beast.health / Math.max(1e-6, beast.vigor) <= phaseRules.at;
/** What a pattern's strike does to whom it catches, against the slam's: `power` times its shares, thrown `push` tiles
 * from the mark's middle, its start, or across its line. */
interface Hit {
  power: number;
  push: number;
  from: 'middle' | 'start' | 'across';
  /** Frost breath: the struck all but stand for a moment (`freezeRules`). */
  freeze?: boolean;
  /** The ground stays alight this many seconds (`groundRules`). */
  ground?: number;
  /** Storm call: the struck stagger this many seconds (`stormRules`). */
  stagger?: number;
}
/** The numbers of every pattern (tiles and seconds). `reach` is how far Odin may stand for it to begin, `near` how near
 * he may not. */
export const patternRules = {
  /** A strike laid on a building hits it as this many of the boss's blows on a wall. */
  wallBlows: 3,
  /** The slam laid on the line instead of Odin: this share of its radius, and this much longer to fill. */
  onLine: { radius: 0.72, longer: 0.5 },
  hammer: { reach: 3.6, radius: 3.1, half: 0.42, windup: 1.3, hit: { power: 1.35, push: 2.1, from: 'start' } as Hit },
  shockwave: { reach: 8, near: 2, length: 8.4, half: 0.6, pieces: 5, windup: 1.2, roll: 0.14, hit: { power: 0.7, push: 1.1, from: 'across' } as Hit },
  uproot: { reach: 7, tree: 3.6, pull: 0.9, swings: [2, 3] as const, radius: 3.3, inner: 0.3, half: 1.15, windup: 1.0, gap: 0.7, hit: { power: 0.8, push: 1.5, from: 'start' } as Hit,
    /** It ends by throwing the tree when Odin stands farther than `throwFrom`, else by breaking it on its last swing. */
    throwFrom: 2.6, length: 7, lineHalf: 0.6, throwWindup: 0.8, flight: 0.45, thrown: { power: 0.9, push: 1.2, from: 'across' } as Hit },
  throw: { reach: 9.5, near: 3.4, rock: 3.2, lift: 0.9, flight: 1.0, radius: 1.35, hit: { power: 0.9, push: 1.1, from: 'middle' } as Hit },
  breath: { reach: 4.4, radius: 4.3, inner: 0.3, half: 0.5, windup: 1.3, hit: { power: 0.5, push: 0.4, from: 'start', freeze: true } as Hit },
  shards: { reach: 8, near: 1.5, count: 5, spread: 0.5, length: 7.2, half: 0.32, windup: 1.1, hit: { power: 0.5, push: 0.7, from: 'across' } as Hit },
  /** Two a cast, a soldier and an archer, raised only when none of its dead stands: each raider has been worth about one
   * tree child since 2026-12-06 (a raised soldier 6 times the old one in health by bite), so a cast is about what eight
   * were (it was 8, with 4 standing and every fourth an archer). */
  graves: { reach: 12, count: 2, most: 1, archers: 2, ring: [1.7, 2.8] as const, windup: 1.4, radius: 0.42 },
  charge: { reach: 9, near: 2.8, past: 2.2, half: 0.75, windup: 1.2, dash: 0.4, hit: { power: 0.8, push: 1.7, from: 'across' } as Hit },
  /** The frost giant lord's short lunge (the user, 2026-12-03: "a sideways dash too (just a slight dash)"): a dash of at
   * most `length` tiles through a knot of Odin's people, turned `side` radians off the straight way, either side. */
  lunge: { reach: 6, near: 1.2, length: 2.8, least: 1.2, side: 0.55, half: 0.6, windup: 0.9, dash: 0.25, hit: { power: 0.55, push: 1.0, from: 'across' } as Hit },
  axe: { reach: 3.8, radius: 3.0, inner: 0.3, half: 1.0, windup: 1.2, hit: { power: 1.1, push: 1.6, from: 'start' } as Hit },
  firebreath: { reach: 4.6, radius: 4.4, inner: 0.3, half: 0.5, windup: 1.3, hit: { power: 0.5, push: 0.4, from: 'start', ground: 3 } as Hit },
  boulder: { reach: 9.5, near: 3.4, lift: 0.9, flight: 1.0, radius: 1.35, hit: { power: 0.9, push: 1.1, from: 'middle', ground: 2.5 } as Hit },
  sweep: { reach: 4.2, radius: 3.8, inner: 0.3, half: 1.4, windup: 1.3, hit: { power: 1.0, push: 1.8, from: 'start' } as Hit },
  rain: { reach: 9, root: 0.6, count: 7, near: 4, clear: 2.2, radius: 0.95, fill: 1.4, stagger: 0.18, hit: { power: 0.35, push: 0.5, from: 'middle' } as Hit },
  /** Pillars of fire: a round under Odin and a ring of rounds about him with room to stand between them, all bursting
   * up together after one fill; the ground burns a moment after. */
  pillars: { reach: 9, root: 0.8, ring: 6, distance: 2.7, radius: 0.85, fill: 1.6, hit: { power: 0.5, push: 0.8, from: 'middle', ground: 1.5 } as Hit },
  eruption: { below: 1 / 3, root: 2.4, radius: 3.6, hit: { power: 1.2, push: 2.2, from: 'middle', ground: 3 } as Hit },
};
/** Frost breath: the struck walk at `pace` of their own for `seconds`, all but frozen, beside the frost's chill. */
export const freezeRules = { pace: 0.2, seconds: 1.4 };
/** Burning ground: every `tick` seconds whoever stands in it loses this share (Odin's, a tree child's before its
 * vitality) and burns as from a fire blow. */
export const groundRules = { tick: 0.5, odin: 0.012, child: 0.03 };

/** A strike laid by a pattern: its mark, when it lands, and what it does then. */
interface Strike {
  pattern: PatternId;
  shape: MarkShape;
  lands: number;
  hit: Hit | null;
  /** Laid with no danger in it (a grave opening, a tree pulled up): no tree child steps out of it. */
  safe?: boolean;
  /** What its cues are named for the picture (`boss:<fx>`), when not its pattern; `quiet` sends none. */
  fx?: string;
  quiet?: boolean;
  /** A building of Odin's it was laid on: struck as a raider's blow on a wall is, `wallBlows` times. */
  building?: Building;
  /** When a dash's lane was laid, and whether it has been let go early (`releaseEmpty`). */
  laid?: number;
  released?: boolean;
  /** What else happens as it lands: the charge's dash, the skeletons climbing out, the tree let go. */
  then?: (town: PatternTown, beast: Monster) => void;
}
/** One step of a pattern: begun `gap` seconds after the last step is done, it roots the boss for `root` seconds and
 * lays its strikes, aimed then; none aborts the rest. */
interface Step {
  gap: number;
  root: number;
  lay(town: PatternTown, beast: Monster, odin: Aim): Strike[] | null;
}
/** What a boss holds, for the picture: a tree it pulled up (the map's own, by its cell and index), a rock, molten rock. */
export interface Held {
  item: 'tree' | 'rock' | 'molten';
  since: number;
  cell: number;
  index: number;
}
/** A thing thrown, in flight from `from` to `to` between `start` and `lands`. */
export interface Flight {
  item: 'tree' | 'rock' | 'molten';
  from: Point;
  to: Point;
  start: number;
  lands: number;
  cell: number;
  index: number;
}
export interface Burning {
  shape: MarkShape;
  until: number;
  next: number;
  from: number;
}
/** A charge or a lunge under way: the body runs from `from` to `to`, and whoever of Odin's its body reaches on the way
 * (within `half` of where it is now) is struck by `hit` once, as it is reached. */
interface Dash {
  from: Point;
  to: Point;
  start: number;
  end: number;
  hit?: Hit;
  half?: number;
  pattern?: PatternId;
  struck?: Set<Person>;
}
interface PatternState {
  /** When the next pattern may begin, and how many have begun. */
  next: number;
  turn: number;
  steps: Step[];
  stepAt: number;
  strikes: Strike[];
  rootUntil: number;
  dash: Dash | null;
  held: Held | null;
  flights: Flight[];
  burning: Burning[];
  erupted: boolean;
  /** Whether it has roared into its second phase (a load past half its health starts there without the roar). */
  roared: boolean;
  tag: number;
  /** A study's or test's pick for the next pattern. */
  forced: PatternId | null;
  /** The pattern under way and where it was first aimed. */
  pattern: PatternId | null;
  aim: Aim | null;
  stepsBegun: number;
}
export interface PatternTown extends CombatTown {
  strikeDown(p: Person, cause: string, notice?: string): void;
}
const states = new WeakMap<Monster, PatternState>();
function stateOf(town: TownState, beast: Monster): PatternState {
  let state = states.get(beast);
  if (!state) {
    states.set(beast, (state = {
      next: town.time + bossRules.first, turn: 0, steps: [], stepAt: 0, strikes: [], rootUntil: -1, dash: null, held: null,
      flights: [], burning: [], erupted: false, roared: phaseTwo(beast), tag: 0, forced: null, pattern: null, aim: null, stepsBegun: 0,
    }));
  }
  return state;
}
/** What the picture reads of a boss's pattern: what it holds, what flies, what burns, where it dashes. */
export function bossProps(beast: Monster): Readonly<Pick<PatternState, 'held' | 'flights' | 'burning' | 'dash'>> | undefined {
  return states.get(beast);
}
/** For the studies and the tests: the pattern `beast` takes up next, when it next may. */
export function forcePattern(town: TownState, beast: Monster, id: PatternId, now = true): void {
  const state = stateOf(town, beast);
  state.forced = id;
  if (now) state.next = Math.min(state.next, town.time);
}

const hittable = (p: Person): boolean => !p.inside && p.health > 0 && p.downedAt < 0 && belongsToFaction(p);
const frozen = new WeakMap<Person, number>();
/** The share of their pace someone of Odin's walks at: all but frozen a moment after the frost breath. */
export const frozenPace = (town: TownState, p: Person): number =>
  ((frozen.get(p) ?? -1) > town.time ? freezeRules.pace : (staggered.get(p) ?? -1) > town.time ? stormRules.staggerPace : 1);
const staggered = new WeakMap<Person, number>();
/** True while `p` is held by the frost breath, for the picture. */
export const frozenNow = (town: TownState, p: Person): boolean => (frozen.get(p) ?? -1) > town.time;
/** Odin's share of a strike of `power`: the slam's, growing with the boss's number. */
const odinShare = (beast: Monster, power: number): number =>
  Math.min(bossRules.odinMost, bossRules.odinShare + bossRules.odinGrow * bossNumber(beast)) * power;
const facingTo = (from: Point, to: Point): number => Math.atan2(to.y - from.y, to.x - from.x);
const ahead = (from: Point, facing: number, by: number): Point =>
  point(from.x + Math.cos(facing) * by, from.y + Math.sin(facing) * by);
const sector = (at: Point, facing: number, radius: number, inner: number, half: number): MarkShape =>
  ({ kind: 'sector', at: { ...at }, facing, radius, inner, half });
const band = (from: Point, to: Point, half: number): MarkShape => ({ kind: 'band', from: { ...from }, to: { ...to }, half });
/** The way from `from` toward `facing` up to `length`, stopped short where the ground can no longer be walked. */
function clearRun(town: TownState, from: Point, facing: number, length: number): Point {
  let end = { ...from };
  for (let d = 0.25; d <= length + 1e-6; d += 0.25) {
    const at = ahead(from, facing, d);
    if (!town.grid.walkable(at)) break;
    end = at;
  }
  return end;
}

/** The strike lands: everyone of Odin's inside its mark is hurt and thrown, and its own `then` follows. */
function land(town: PatternTown, beast: Monster, strike: Strike): void {
  const { shape, hit } = strike;
  // A dash's lane is struck by its body as it runs (`dashOn`), never all at once.
  if (hit && !isDash(strike.pattern)) {
    const middle = shapeMiddle(shape);
    for (const p of town.folk) {
      if (!hittable(p) || !insideShape(shape, p.position)) continue;
      const from = shape.kind === 'band' && hit.from === 'across' ? closestOnSegment(p.position, shape.from, shape.to)
        : shape.kind === 'sector' && hit.from === 'start' ? shape.at : middle;
      strikeOne(town, beast, strike.fx ?? strike.pattern, hit, p, from);
    }
  }
  if (hit?.ground) {
    const state = stateOf(town, beast);
    state.burning.push({ shape, from: town.time, until: town.time + hit.ground, next: town.time + groundRules.tick });
    noteMark(town, shape, town.time + hit.ground, true);
  }
  landRest(town, beast, strike);
}
const isDash = (pattern: PatternId): boolean => pattern === 'charge' || pattern === 'lunge';
/** One of Odin's struck by a pattern's `hit`, thrown away from `from`. */
function strikeOne(town: PatternTown, beast: Monster, name: string, hit: Hit, p: Person, from: Point): void {
  const odin = odinOf(town);
  {
    {
      const ward = spendHornGuard(p, town.time);
      const share = ward * (p === odin ? odinShare(beast, hit.power) : (bossRules.childShare * hit.power) / Math.max(1, p.vitalityMultiplier()));
      town.engage(p);
      p.health = f(p.health - share);
      strikeWithFamily(town, beast, p, share);
      if (hit.freeze) frozen.set(p, town.time + freezeRules.seconds);
      if (hit.stagger) staggered.set(p, town.time + hit.stagger);
      town.blows.push({
        serial: town.nextBlow++, from: { ...beast.position }, to: { ...p.position }, damage: Math.max(1, Math.round(share * 100)),
        onPerson: true, ranged: false, at: town.time, person: p.id, strike: StrikeKind.Single, primary: true,
      });
      if (p.health <= 0) {
        town.strikeDown(p, `Killed by the guardian's ${name}`, p.name + ' was killed by the guardian');
        return;
      }
      if (hit.push > 0) pushAway(town, p, from, hit.push * ward);
    }
  }
}
function landRest(town: PatternTown, beast: Monster, strike: Strike): void {
  const { shape, hit } = strike;
  // A heavy strike tears out the trees and breaks the rocks it lands on (`boss-wreck.ts`).
  // A bolt splits and chars the trees it strikes: they stand burning a moment and fall to ash.
  if (hit && strike.pattern === 'storm') wreckIn(town, shape, shapeMiddle(shape), wreckRules.strike, true);
  if (hit && wreckRules.patterns.includes(strike.pattern) && !isDash(strike.pattern))
    wreckIn(town, shape, shape.kind === 'sector' ? shape.at : shape.kind === 'band' && hit.from === 'across' ? shape.from : beast.position, wreckRules.strike, bossKind(town, beast) === BossKind.Surtr);
  if (strike.building && town.placed.includes(strike.building) && hit)
    for (let i = 0; i < patternRules.wallBlows; ++i) strikeBuilding(town as never, beast, strike.building);
  // The slam keeps its own cue (a round about the boss's own creature), the rest name their pattern and shape.
  if (strike.pattern === 'slam') town.emit(CombatCue.Slam, shapeMiddle(shape), { creature: beast.id, radius: shapeReach(shape) });
  else if (!strike.quiet)
    town.emit(CombatCue.Slam, shapeMiddle(shape), { creature: -1, radius: shapeReach(shape), text: 'boss:' + (strike.fx ?? strike.pattern), mark: shape });
  strike.then?.(town, beast);
}
/** Lays `strike`'s mark: the slam as it always was, any other with its shape and pattern named. */
function lay(town: PatternTown, beast: Monster, strike: Strike, state: PatternState): void {
  const fill = strike.lands - town.time;
  if (strike.pattern === 'slam') {
    town.emit(CombatCue.Telegraph, shapeMiddle(strike.shape), { creature: beast.id, radius: shapeReach(strike.shape), duration: fill });
    return;
  }
  strike.shape.tag = ++state.tag + beast.id * 4096;
  if (!strike.safe) noteMark(town, strike.shape, strike.lands);
  if (strike.quiet) return;
  town.emit(CombatCue.Telegraph, shapeMiddle(strike.shape), {
    creature: -1, radius: shapeReach(strike.shape), duration: fill, text: 'boss:' + (strike.fx ?? strike.pattern), mark: strike.shape,
  });
}

/** A charge or a lunge: its lane filled for `windup`, then the body runs it in `dash` seconds over its full length (less
 * for a shorter lane), striking whoever its body reaches. */
function dashStrike(town: TownState, pattern: 'charge' | 'lunge', from: Point, end: Point,
  rules: { half: number; windup: number; dash: number; hit: Hit }): Strike {
  const full = Math.max(1e-6, distance(from, end)), strike = now(town, pattern, band(from, end, rules.half), rules.windup, rules.hit);
  strike.laid = town.time;
  strike.then = (town, beast) => {
    if (!strike.released) ++releaseTally.full;
    const lane = strike.shape as Extract<MarkShape, { kind: 'band' }>, share = distance(lane.from, lane.to) / full;
    stateOf(town, beast).dash = { from: { ...lane.from }, to: { ...lane.to }, start: town.time, end: town.time + rules.dash * share,
      hit: rules.hit, half: rules.half, pattern, struck: new Set() };
  };
  return strike;
}
/** Dash release (the user, 2026-12-06: "if there is no unit in the area, use it right away, by as much as has been
 * charged"): a dash's lane left empty of Odin's people while it fills is let go at once, its length the share charged
 * (at least `least`), aimed again at its mark, its shortened lane shown `beat` seconds first. */
/** `reaim` is off: aimed again at its mark, the shortened dash caught whoever had just stepped out (14 hits on a line
 * that dodged where the full dash made none), so a dodge was worth nothing; it keeps the way it charged. */
export const releaseRules = { on: true, least: 0.35, beat: 0.2, reaim: false };
export const releaseTally = { released: 0, full: 0 };
function releaseEmpty(town: PatternTown, beast: Monster, state: PatternState): void {
  for (const strike of state.strikes) {
    if (!releaseRules.on || !isDash(strike.pattern) || strike.released || strike.laid === undefined || strike.shape.kind !== 'band') continue;
    if (strike.lands - town.time <= releaseRules.beat + 1e-6) continue;
    const lane = strike.shape;
    if (town.folk.some((p) => hittable(p) && insideShape(lane, p.position))) continue;
    const charged = Math.max(releaseRules.least, (town.time - strike.laid) / Math.max(1e-6, strike.lands - strike.laid)),
      full = distance(lane.from, lane.to), aim = releaseRules.reaim ? aimFor(town, beast, strike.pattern)?.position ?? lane.to : lane.to,
      to = clearRun(town, lane.from, facingTo(lane.from, aim), full * charged);
    strike.released = true;
    ++releaseTally.released;
    if (distance(to, lane.from) < 0.5) continue;
    const tag = lane.tag;
    strike.shape = { ...band(lane.from, to, lane.half), tag };
    strike.lands = town.time + releaseRules.beat;
    state.rootUntil = strike.lands;
    beast.windupUntil = strike.lands;
    beginBossMotion(beast, true, strike.laid, strike.lands, to);
    noteMark(town, strike.shape, strike.lands);
    town.emit(CombatCue.Telegraph, shapeMiddle(strike.shape), {
      creature: -1, radius: shapeReach(strike.shape), duration: releaseRules.beat, text: 'boss:' + strike.pattern, mark: strike.shape,
    });
  }
}
/** One tick of a dash: the body moves on and strikes whoever it reaches. */
function dashOn(town: PatternTown, beast: Monster, dash: Dash): void {
  if (!dash.hit || !dash.struck) return;
  const reach = dash.half ?? 0, lane = band(dash.from, dash.to, reach);
  for (const p of town.folk) {
    // Only who is still in its lane as its body reaches them: one who stepped out of the mark is passed by.
    if (dash.struck.has(p) || !hittable(p) || distance(p.position, beast.position) > reach || !insideShape(lane, p.position)) continue;
    dash.struck.add(p);
    dashContacts.push(distance(p.position, beast.position) <= reach + 1e-6);
    strikeOne(town, beast, dash.pattern ?? 'charge', dash.hit, p, closestOnSegment(p.position, dash.from, dash.to));
  }
}
/** For the studies: whether each dash hit came while the body was within its contact reach. */
export const dashContacts: boolean[] = [];
/** One strike laid at once, landing after `fill`. */
const now = (town: TownState, pattern: PatternId, shape: MarkShape, fill: number, hit: Hit | null, then?: Strike['then']): Strike =>
  ({ pattern, shape, lands: town.time + fill, hit, then });

/** The tree nearest `beast` within `reach`, as a cell and the index of its last tree. */
function treeNear(town: TownState, at: Point, reach: number): { cell: number; index: number; foot: Point } | null {
  const map = town.world;
  let best: { cell: number; index: number; foot: Point } | null = null, gap = Infinity;
  for (let y = Math.floor(at.y - reach); y <= Math.ceil(at.y + reach); ++y)
    for (let x = Math.floor(at.x - reach); x <= Math.ceil(at.x + reach); ++x) {
      if (!map.inside(x, y) || map.at(x, y).trees <= 0) continue;
      const index = map.at(x, y).trees - 1, foot = treePosition(map, x, y, index), d = distance(foot, at);
      if (d <= reach && d < gap) {
        gap = d;
        best = { cell: y * map.width() + x, index, foot };
      }
    }
  return best;
}
/** A loose rock of the land nearest `at` within `reach`, as its cell. */
function rockNear(town: TownState, at: Point, reach: number): number {
  const map = town.world;
  let best = -1, gap = Infinity;
  for (let y = Math.floor(at.y - reach); y <= Math.ceil(at.y + reach); ++y)
    for (let x = Math.floor(at.x - reach); x <= Math.ceil(at.x + reach); ++x) {
      const cell = y * map.width() + x;
      if (!map.inside(x, y) || cell === map.basaltCell || map.at(x, y).terrain !== Terrain.Rock || !deposit(map, x, y)) continue;
      const d = distance(rockPosition(x, y), at);
      if (d <= reach && d < gap) {
        gap = d;
        best = cell;
      }
    }
  return best;
}
/** What a pattern is aimed at: a spot of Odin's people, and the building there when it is a building. */
export interface Aim {
  position: Point;
  building?: Building;
}
/** How each pattern's aim is chosen: within `reach` of the boss and no nearer than `near`, weighing who stands within
 * `knot` of the spot; `ground` patterns are now and then laid on a building of Odin's instead. */
const aimRules: Partial<Record<PatternId, { reach: number; near?: number; knot: number; ground?: boolean }>> = {
  slam: { reach: 5, knot: 2.4, ground: true },
  hammer: { reach: patternRules.hammer.reach, knot: 1.4 },
  shockwave: { reach: patternRules.shockwave.reach, near: patternRules.shockwave.near, knot: 1.2 },
  uproot: { reach: patternRules.uproot.reach, knot: 2 },
  throw: { reach: patternRules.throw.reach, near: patternRules.throw.near, knot: patternRules.throw.radius, ground: true },
  breath: { reach: patternRules.breath.reach, knot: 1.6 },
  shards: { reach: patternRules.shards.reach, near: patternRules.shards.near, knot: 1.2 },
  graves: { reach: patternRules.graves.reach, knot: 1 },
  charge: { reach: patternRules.charge.reach, near: patternRules.charge.near, knot: 1.5 },
  lunge: { reach: patternRules.lunge.reach, near: patternRules.lunge.near, knot: 1.4 },
  axe: { reach: patternRules.axe.reach, knot: 1.6 },
  firebreath: { reach: patternRules.firebreath.reach, knot: 1.6 },
  boulder: { reach: patternRules.boulder.reach, near: patternRules.boulder.near, knot: patternRules.boulder.radius, ground: true },
  sweep: { reach: patternRules.sweep.reach, knot: 1.8 },
  rain: { reach: patternRules.rain.reach, knot: 2, ground: true },
  pillars: { reach: patternRules.pillars.reach, knot: patternRules.pillars.distance, ground: true },
  storm: { reach: stormRules.reach, knot: 1.6 },
};
/** Who weighs how much in a boss's aim: Odin a little more (so he is the target when he stands alone or among as many),
 * archers and mages at the back, the front line's blades. */
export const aimWeights = { odin: 1.6, ranged: 1.4, front: 1.2, other: 1, jitter: 0.25, building: 0.2 };
/**
 * Where pattern `id` of `beast` is best aimed (the user, 2026-12-02: "the enemies always seem to use their skills only
 * on Odin"): the spot of one of Odin's people within its reach about whom the most stand, weighed by `aimWeights`, a
 * little shuffled by the boss's turn so a tie goes now one way, now another; for a pattern that falls on the ground,
 * now and then a building of his within reach. Odin is the aim only when he is the best of them or stands alone.
 */
function aimFor(town: TownState, beast: Monster, id: PatternId): Aim | null {
  const rule = aimRules[id];
  if (!rule) return null;
  const seed = town.world.seed(), turn = stateOf(town, beast).turn, odin = odinOf(town), near = rule.near ?? 0,
    within = (at: Point) => {
      const d = distance(at, beast.position);
      return d <= rule.reach && d >= near;
    };
  if (rule.ground && hash01(seed, beast.id * 64 + turn, 0, 0xb1d) < aimWeights.building) {
    const building = town.placed
      .filter((b) => b.faction === town.controlFaction && b.built() && within(b.footprint().center))
      .sort((a, b) => distance(a.footprint().center, beast.position) - distance(b.footprint().center, beast.position))[0];
    if (building) return { position: { ...building.footprint().center }, building };
  }
  const weight = (q: Person): number =>
    q === odin ? aimWeights.odin
      : q.calling === Calling.Ranger || q.calling === Calling.Mage ? aimWeights.ranged
        : q.calling === Calling.Warrior || q.calling === Calling.Traveller ? aimWeights.front : aimWeights.other;
  const folk = town.folk.filter(hittable);
  let best: Aim | null = null, score = -Infinity;
  for (const p of folk) {
    if (!within(p.position)) continue;
    let s = hash01(seed, beast.id * 64 + turn, p.id, 0xa1f) * aimWeights.jitter - distance(p.position, beast.position) * 0.01;
    for (const q of folk) if (distance(q.position, p.position) <= rule.knot) s += weight(q);
    if (s > score) {
      score = s;
      best = { position: { ...p.position } };
    }
  }
  return best;
}
/** Skeleton soldiers climb out of the graves round the king and go for the nearest of Odin's; they crumble when he falls. */
const summonedBy = new WeakMap<Monster, number>();
export const summonerOf = (beast: Monster): number => summonedBy.get(beast) ?? -1;
function raiseDead(town: PatternTown, beast: Monster, graves: readonly Point[]): void {
  const lair = town.beasts.find((m) => m.raider && m.health > 0 && m !== beast)?.lair ?? beast.lair,
    family = familyOf(town, beast),
    hard = town.combatField ? 1 : hardnessNow(town),
    raised: Monster[] = [];
  for (const [i, at] of graves.entries()) {
    const rank = i % patternRules.graves.archers === patternRules.graves.archers - 1 ? MonsterRank.Spitter : MonsterRank.Grunt;
    // Of the frost's upright ones only (no wolf climbs out of a grave): the look is the id's (`lookOf`).
    while (lookOf(family, town.nextMonster, rank).body === FoeBody.Wolf) ++town.nextMonster;
    const m = new Monster(town.nextMonster++, lair, at);
    m.raider = true;
    m.home = { ...at };
    m.prey = -1;
    m.health = siegeRaids.health * siegeRaids.minionHealth;
    m.strength = siegeRaids.strength;
    m.bornAt = town.time;
    rankMonster(m, rank);
    m.health = f(m.health * hard);
    m.vigor = f(m.vigor * hard);
    m.strength = f(m.strength * hard);
    dressForStep(town, m);
    summonedBy.set(m, beast.id);
    outsideCap(m);
    town.beasts.push(m);
    raised.push(m);
  }
  // They go for whoever of Odin's is nearest, the line before him, as any raider does.
  for (const m of raised) planRaiderApproach(town, m);
}
/** A boss has fallen: what it summoned crumbles where it stands, felled as by Odin's own hand. */
export function crumbleSummoned(town: CombatTown, boss: Monster): void {
  const odin = odinOf(town);
  for (const m of town.beasts) if (m.health > 0 && summonedBy.get(m) === boss.id) town.hurtCreature(m, m.health + 1, odin);
}
const summonedAlive = (town: TownState, beast: Monster): number =>
  town.beasts.reduce((n, m) => n + (m.health > 0 && summonedBy.get(m) === beast.id ? 1 : 0), 0);

/** One strike aimed at Odin from the boss's feet: a cone, wedge or sweep of `rules`. */
const sectorStep = (pattern: PatternId, rules: { reach: number; radius: number; inner?: number; half: number; windup: number; hit: Hit }): Step => ({
  gap: 0, root: rules.windup,
  lay: (town, beast, odin) => [now(town, pattern, sector(beast.position, facingTo(beast.position, odin.position), rules.radius, rules.inner ?? 0, rules.half), rules.windup, rules.hit)],
});
/** A rock lifted and thrown in an arc to where it does most harm: it flies `flight` seconds after the lift. */
function throwSteps(pattern: 'throw' | 'boulder', rules: typeof patternRules.throw | typeof patternRules.boulder): Step[] {
  return [{
    gap: 0, root: rules.lift,
    lay: (town, beast) => {
      const aim = aimFor(town, beast, pattern);
      if (!aim) return null;
      const at = aim.position;
      const state = stateOf(town, beast);
      // A loose rock of the land is lifted where there is one near; else a boulder is torn out of the ground.
      const cell = pattern === 'throw' ? rockNear(town, beast.position, patternRules.throw.rock) : -1;
      if (cell >= 0) {
        const map = town.world;
        map.tiles[cell].quarried = true;
        map.setMiningStage(cell, 0);
        sourceGone(town, cell);
        town.sceneryChanged(cell);
      }
      const item = pattern === 'boulder' ? 'molten' : 'rock';
      state.held = { item, since: town.time, cell, index: 0 };
      const lands = town.time + rules.lift + rules.flight;
      // In its second phase the captain hurls a volley of molten boulders, round the aim one after another.
      const volley = pattern === 'boulder' && phaseTwo(beast) ? phaseRules.volley : 1,
        stones: Strike[] = Array.from({ length: volley }, (_, i) => ({
          pattern, shape: round(i ? town.grid.nearestWalkable(ahead(at, (i / (volley - 1)) * Math.PI * 2 + 0.5, rules.radius * 2.4)) : at, rules.radius),
          lands: lands + i * 0.3, hit: rules.hit, building: i ? undefined : aim.building,
        }));
      return [...stones, {
        // Let go at the end of the lift: from then it is in flight.
        pattern, shape: round(beast.position, 0), lands: town.time + rules.lift, hit: null, safe: true, quiet: true,
        then: (town, beast) => {
          state.held = null;
          for (const [i, stone] of stones.entries())
            state.flights.push({ item, from: { ...beast.position }, to: stone.shape.kind === 'round' ? stone.shape.at : at, start: town.time + i * 0.3, lands: stone.lands, cell: i ? -1 : cell, index: i });
        },
      }];
    },
  }];
}
/** The steps of pattern `id` for `beast` against `odin`, or null when the moment does not suit it. */
function plan(town: PatternTown, beast: Monster, id: PatternId): Step[] | null {
  const r = patternRules, odin = id === 'eruption' || id === 'roar' ? { position: { ...beast.position } } : aimFor(town, beast, id);
  if (!odin) return null;
  // Where it is aimed is kept for its first step (`begin`); a later step aims afresh.
  stateOf(town, beast).aim = odin;
  stateOf(town, beast).stepsBegun = 0;
  const gap = distance(odin.position, beast.position), person = odinOf(town);
  switch (id) {
    case 'slam': {
      if (gap > bossRules.slamReach) return null;
      // Laid on the line rather than on Odin, it is narrower and fills longer: a tree child walks slower than he does,
      // and one in its middle must still have time to step out.
      const atOdin = !!person && distance(odin.position, person.position) < 0.5,
        radius = atOdin ? bossRules.slamRadius : bossRules.slamRadius * patternRules.onLine.radius,
        windup = atOdin ? bossRules.windup : bossRules.windup + patternRules.onLine.longer;
      return [{
        gap: 0, root: windup,
        lay: (town, _beast, odin) => [{ ...now(town, 'slam', round(odin.position, radius), windup, { power: 1, push: bossRules.throw, from: 'middle' }), building: odin.building }],
      }];
    }
    case 'hammer':
      return gap <= r.hammer.reach ? [sectorStep('hammer', { ...r.hammer, inner: 0 })] : null;
    case 'axe':
      return gap <= r.axe.reach ? [sectorStep('axe', r.axe)] : null;
    case 'sweep':
      return gap <= r.sweep.reach ? [sectorStep('sweep', r.sweep)] : null;
    case 'breath':
      return gap <= r.breath.reach ? [sectorStep('breath', r.breath)] : null;
    case 'firebreath':
      return gap <= r.firebreath.reach ? [sectorStep('firebreath', r.firebreath)] : null;
    case 'shockwave': {
      if (gap > r.shockwave.reach || gap < r.shockwave.near) return null;
      return [{
        gap: 0, root: r.shockwave.windup + r.shockwave.roll * (r.shockwave.pieces - 1),
        lay: (town, beast, odin) => {
          // A wave rolling out along the ground from its feet through Odin: its pieces land one after another.
          const facing = facingTo(beast.position, odin.position), piece = r.shockwave.length / r.shockwave.pieces,
            start = ahead(beast.position, facing, 0.4);
          return Array.from({ length: r.shockwave.pieces }, (_, i) =>
            now(town, 'shockwave', band(ahead(start, facing, piece * i), ahead(start, facing, piece * (i + 1)), r.shockwave.half),
              r.shockwave.windup + r.shockwave.roll * i, r.shockwave.hit));
        },
      }];
    }
    case 'shards': {
      if (gap > r.shards.reach || gap < r.shards.near) return null;
      return [{
        gap: 0, root: r.shards.windup,
        lay: (town, beast, odin) => {
          const facing = facingTo(beast.position, odin.position), wide = phaseTwo(beast),
            n = wide ? phaseRules.fan : r.shards.count, spread = wide ? phaseRules.fanSpread : r.shards.spread;
          return Array.from({ length: n }, (_, i) => {
            const a = facing + (n > 1 ? (i / (n - 1) - 0.5) * 2 * spread : 0),
              from = ahead(beast.position, a, 0.5);
            return now(town, 'shards', band(from, ahead(from, a, r.shards.length), r.shards.half), r.shards.windup, r.shards.hit);
          });
        },
      }];
    }
    case 'charge': {
      if (gap > r.charge.reach || gap < r.charge.near) return null;
      return [{
        gap: 0, root: r.charge.windup,
        lay: (town, beast, odin) => {
          const facing = facingTo(beast.position, odin.position),
            end = clearRun(town, beast.position, facing, gap + r.charge.past);
          if (distance(end, beast.position) < r.charge.near) return null;
          const from = { ...beast.position };
          return [dashStrike(town, 'charge', from, end, r.charge)];
        },
      }];
    }
    case 'lunge': {
      if (gap > r.lunge.reach || gap < r.lunge.near) return null;
      return [{
        gap: 0, root: r.lunge.windup,
        lay: (town, beast, aim) => {
          // Aslant across the knot it is aimed at, the side drawn from the seed and its turn.
          const turn = stateOf(town, beast).turn,
            side = hash01(town.world.seed(), beast.id, turn, 0x1a9e) < 0.5 ? -1 : 1,
            facing = facingTo(beast.position, aim.position) + side * r.lunge.side,
            end = clearRun(town, beast.position, facing, Math.min(r.lunge.length, distance(beast.position, aim.position) + 0.8));
          if (distance(end, beast.position) < r.lunge.least) return null;
          const from = { ...beast.position };
          return [dashStrike(town, 'lunge', from, end, r.lunge)];
        },
      }];
    }
    case 'graves': {
      if (gap > r.graves.reach || summonedAlive(town, beast) >= r.graves.most) return null;
      return [{
        gap: 0, root: r.graves.windup,
        lay: (town, beast) => {
          const graves: Point[] = [];
          for (let i = 0; i < r.graves.count; ++i) {
            const a = ((i + hash01(town.world.seed(), beast.id, i, 0x9a7e)) / r.graves.count) * Math.PI * 2,
              d = r.graves.ring[0] + (r.graves.ring[1] - r.graves.ring[0]) * hash01(town.world.seed(), beast.id, i, 0x9a7f);
            graves.push(town.grid.nearestWalkable(ahead(beast.position, a, d)));
          }
          const strikes: Strike[] = graves.map((at) => ({ ...now(town, 'graves', round(at, r.graves.radius), r.graves.windup, null), safe: true }));
          strikes[0].then = (town, beast) => raiseDead(town, beast, graves);
          return strikes;
        },
      }];
    }
    case 'throw':
      return throwSteps('throw', r.throw);
    case 'boulder':
      return throwSteps('boulder', r.boulder);
    case 'uproot': {
      const u = r.uproot;
      if (gap > u.reach) return null;
      const tree = treeNear(town, beast.position, u.tree);
      if (!tree) return null;
      const swings = u.swings[hash01(town.world.seed(), beast.id, stateOf(town, beast).turn, 0x7ee) < 0.5 ? 0 : 1];
      const steps: Step[] = [{
        gap: 0, root: u.pull,
        lay: (town, beast) => {
          // The map's own tree is pulled out of the ground: its tile keeps the stump of a felled one.
          const { x, y } = { x: tree.cell % town.world.width(), y: Math.floor(tree.cell / town.world.width()) };
          if (town.world.at(x, y).trees - 1 !== tree.index) return null;
          --town.world.at(x, y).trees;
          sourceGone(town, tree.cell);
          town.sceneryChanged(tree.cell);
          stateOf(town, beast).held = { item: 'tree', since: town.time, cell: tree.cell, index: tree.index };
          return [{ ...now(town, 'uproot', round(tree.foot, 0.5), u.pull, null), safe: true, fx: 'pull' }];
        },
      }];
      for (let i = 0; i < swings; ++i)
        steps.push({
          gap: i ? u.gap : 0.1, root: u.windup,
          lay: (town, beast, odin) => {
            const last = i === swings - 1, far = distance(odin.position, beast.position) > u.throwFrom;
            const swing: Strike = now(town, 'uproot', sector(beast.position, facingTo(beast.position, odin.position), u.radius, u.inner, u.half), u.windup, u.hit,
              // Swung on its last and Odin near, the tree breaks over the ground.
              last && !far ? (town, beast) => { stateOf(town, beast).held = null; } : undefined);
            swing.fx = last && !far ? 'treebreak' : 'treeswing';
            return [swing];
          },
        });
      steps.push({
        gap: u.gap, root: u.throwWindup,
        lay: (town, beast, odin) => {
          const state = stateOf(town, beast);
          if (!state.held) return null;
          const facing = facingTo(beast.position, odin.position), from = ahead(beast.position, facing, 0.6),
            end = clearRun(town, from, facing, u.length), held = state.held;
          return [{ ...now(town, 'uproot', band(from, end, u.lineHalf), u.throwWindup + u.flight, u.thrown), fx: 'treethrow' }, {
            pattern: 'uproot', shape: round(beast.position, 0), lands: town.time + u.throwWindup, hit: null, safe: true, quiet: true,
            then: (town) => {
              state.held = null;
              state.flights.push({ item: 'tree', from, to: end, start: town.time, lands: town.time + u.flight, cell: held.cell, index: held.index });
            },
          }];
        },
      });
      return steps;
    }
    case 'rain': {
      if (gap > r.rain.reach) return null;
      return [{
        gap: 0, root: r.rain.root,
        lay: (town, beast, odin) => {
          // Fire falls round Odin and over the line near him, each spot its own small mark, one after another.
          const seed = town.world.seed(), turn = stateOf(town, beast).turn, folk = town.folk.filter((p) => hittable(p) && p !== odin && distance(p.position, odin.position) <= r.rain.near);
          return Array.from({ length: r.rain.count }, (_, i) => {
            const near = i === 0 ? odin.position : i % 2 && folk.length ? folk[Math.floor(hash01(seed, beast.id * 64 + turn, i, 0xfa1) * folk.length)].position : odin.position,
              a = hash01(seed, beast.id * 64 + turn, i, 0xfa2) * Math.PI * 2,
              d = i === 0 ? 0 : 0.6 + hash01(seed, beast.id * 64 + turn, i, 0xfa3) * (i % 2 ? 0.8 : r.rain.near - 0.6),
              // Only the first falls on Odin himself: the rest keep off him, so the step out of it is an answer.
              spot = ahead(near, a, d),
              off = i === 0 ? spot : distance(spot, odin.position) < r.rain.clear ? ahead(odin.position, a, r.rain.clear) : spot,
              at = town.grid.nearestWalkable(off);
            return { ...now(town, 'rain', round(at, r.rain.radius), r.rain.fill + r.rain.stagger * i, r.rain.hit), building: i ? undefined : odin.building };
          });
        },
      }];
    }
    case 'pillars': {
      if (gap > r.pillars.reach) return null;
      return [{
        gap: 0, root: r.pillars.root,
        lay: (town, beast, odin) => {
          const p = r.pillars, turn = hash01(town.world.seed(), beast.id * 64 + stateOf(town, beast).turn, 0, 0xf11) * Math.PI * 2,
            spots = [odin.position, ...Array.from({ length: p.ring }, (_, i) => ahead(odin.position, turn + (i / p.ring) * Math.PI * 2, p.distance))];
          return spots.map((at, i) => ({ ...now(town, 'pillars', round(town.grid.nearestWalkable(at), p.radius), p.fill, p.hit), building: i ? undefined : odin.building }));
        },
      }];
    }
    case 'storm':
      return gap <= stormRules.reach ? stormSteps(town, beast) : null;
    case 'roar':
      // The turn to its second phase: it stands and roars, its family's breath bursting off it; nothing is struck.
      return [{
        gap: 0, root: phaseRules.roar,
        lay: (town, beast) => [{ ...now(town, 'roar', round(beast.position, 1.6), phaseRules.roar, null), safe: true, quiet: true }],
      }];
    case 'eruption':
      return [{
        gap: 0, root: r.eruption.root,
        lay: (town, beast) => [now(town, 'eruption', round(beast.position, r.eruption.radius), r.eruption.root, r.eruption.hit)],
      }];
  }
}
/** Storm call (`boss-storm.ts`): arms raised, bolts fall on a beat with now and then a held off-beat, each on a mark laid `marks` beats before it
 * where Odin (or the thickest knot of his people) stands then, so the chain chases him. */
function stormSteps(town: PatternTown, beast: Monster): Step[] {
  const s = stormRules, two = phaseTwo(beast), rime = bossKind(town, beast) === BossKind.RimeGiant,
    n = stormBolts(rime, two), beat = stormBeat(two), fill = beat * s.marks,
    turn = stateOf(town, beast).turn, times = stormTimes(town.world.seed(), beast.id * 64 + turn, n, beat),
    hit: Hit = { power: n > 1 ? s.chainPower : s.power, push: 0, from: 'middle', stagger: s.stagger };
  return [{
    gap: 0, root: s.raise + times[n - 1]!,
    lay: (town, beast) => {
      const state = stateOf(town, beast), first = town.time + s.raise;
      // Each mark is laid by a quiet strike a mark's length before its bolt, aimed then.
      const cue = (i: number): Strike => ({
        pattern: 'storm', shape: round(beast.position, 0), lands: first + times[i]! - fill, hit: null, safe: true, quiet: true,
        then: (town, beast) => {
          const at = stormSpot(town, beast, turn, i, aimFor(town, beast, 'storm')?.position),
            bolt: Strike = { pattern: 'storm', shape: round(at, s.radius), lands: first + times[i]!, hit };
          lay(town, beast, bolt, state);
          state.strikes.push(bolt);
          if (i + 1 < n) state.strikes.push(cue(i + 1));
        },
      });
      return [cue(0)];
    },
  }];
}
/** The pattern `beast` takes up now, in turn: the first of its own from where the turn stands that suits the moment. */
function choose(town: PatternTown, beast: Monster, state: PatternState): { id: PatternId; steps: Step[] } | null {
  const take = (id: PatternId) => {
    const steps = plan(town, beast, id);
    return steps ? { id, steps } : null;
  };
  if (state.forced) {
    const forced = take(state.forced);
    state.forced = null;
    if (forced) return forced;
  }
  const kind = bossKind(town, beast), two = phaseTwo(beast);
  // Half its health gone, it roars into its second phase once.
  if (two && !state.roared) {
    state.roared = true;
    return take('roar');
  }
  if (kind === BossKind.Surtr && !state.erupted && beast.health / Math.max(1e-6, beast.vigor) <= patternRules.eruption.below) {
    state.erupted = true;
    return take('eruption');
  }
  const own = kindPatterns[kind].filter((id) => two || !phaseTwoOnly[kind].includes(id));
  for (let k = 0; k < own.length; ++k) {
    const index = (state.turn + k) % own.length, chosen = take(own[index]);
    if (!chosen) continue;
    state.turn = index + 1;
    return chosen;
  }
  return null;
}
/** The pause after a pattern: shorter in the second phase. */
/** The pause between two patterns, as a share of `bossRules.pause` (phase one) and `phaseRules.pause` (phase two): the
 * user, 2026-12-06, "bosses should use their skills more often". */
export const patternGap = { one: 0.65, two: 0.6 };
const pauseOf = (beast: Monster): number => (phaseTwo(beast) ? phaseRules.pause * patternGap.two : bossRules.pause * patternGap.one);
/** Begins the next step of the pattern under way: roots the boss and lays the step's strikes, aimed afresh where the
 * pattern's aim can still be found (a swing follows the knot it is swung at), else where the pattern began. */
function begin(town: PatternTown, beast: Monster, state: PatternState): void {
  const step = state.steps.shift()!,
    aim = (state.stepsBegun++ > 0 && state.pattern && state.pattern !== 'roar' && state.pattern !== 'eruption' ? aimFor(town, beast, state.pattern) : null) ?? state.aim,
    strikes = aim ? step.lay(town, beast, aim) : null;
  if (!aim || !strikes) {
    state.steps = [];
    state.held = null;
    if (!busy(state, town.time)) state.next = town.time + pauseOf(beast);
    return;
  }
  if (step.root > 0) {
    state.rootUntil = town.time + step.root;
    beast.windupUntil = state.rootUntil;
    beast.path = [];
    const { pattern, fx, lands } = strikes[0];
    const swing = pattern === 'slam' || pattern === 'hammer' || pattern === 'shockwave' || pattern === 'axe' ||
      pattern === 'charge' || pattern === 'lunge' || pattern === 'sweep' || fx === 'treeswing' || fx === 'treebreak' || fx === 'treethrow';
    beginBossMotion(beast, swing, town.time, Math.min(lands, state.rootUntil), aim.position);
    // The boss's own wind-up, so its figure rises to the blow (`windupOf`): no mark of its own.
    if (strikes[0].pattern !== 'slam') town.emit(CombatCue.Telegraph, beast.position, { creature: beast.id, radius: 0, duration: step.root, text: strikes[0].pattern === 'roar' ? 'boss:roar' : '' });
  }
  for (const strike of strikes) {
    lay(town, beast, strike, state);
    state.strikes.push(strike);
  }
}
const busy = (state: PatternState, time: number): boolean =>
  !!state.steps.length || !!state.strikes.length || time < state.rootUntil || !!state.dash;

/**
 * One tick of a boss's patterns, before it walks or bites. True while a pattern holds it rooted (winding up or
 * dashing), so the tick goes on to the next creature.
 */
export function stepPatterns(town: PatternTown, beast: Monster): boolean {
  const state = stateOf(town, beast), time = town.time, odin = odinOf(town), was = busy(state, time);
  // What has come due lands, in the order it was laid.
  if (state.strikes.length) releaseEmpty(town, beast, state);
  if (state.strikes.length) {
    const due = state.strikes.filter((s) => s.lands <= time + 1e-6);
    if (due.length) {
      state.strikes = state.strikes.filter((s) => !due.includes(s));
      for (const strike of due) land(town, beast, strike);
      if (!busy(state, time)) state.next = time + pauseOf(beast);
    }
  }
  state.flights = state.flights.filter((flight) => flight.lands > time);
  burn(town, beast, state);
  if (state.rootUntil >= 0 && time >= state.rootUntil - 1e-6) {
    state.rootUntil = -1;
    beast.windupUntil = -1;
  }
  // The pause runs from the end of an attack, however it ended: a slam's root ends with its landing, so the landing
  // alone still found it busy and the next slam came at once.
  if (was && !busy(state, time)) state.next = Math.max(state.next, time + pauseOf(beast));
  if (state.dash) {
    const { from, to, start, end } = state.dash, u = Math.min(1, (time - start) / Math.max(1e-6, end - start));
    beast.position = town.grid.nearestWalkable(point(from.x + (to.x - from.x) * u, from.y + (to.y - from.y) * u));
    beast.path = [];
    dashOn(town, beast, state.dash);
    // It crashes through what stands in its way: a swath of its body's width about where it is now.
    wreckIn(town, round(beast.position, patternRules.charge.half), from, wreckRules.dash);
    if (u >= 1) {
      state.dash = null;
      if (!busy(state, time)) state.next = time + pauseOf(beast);
    }
    return true;
  }
  if (!odin) return time < state.rootUntil;
  // Only from the living shore itself, where it stands in the open and is seen winding up, not from a pass's rocks.
  const open = !bounded(town) || inPlay(town.world, beast.position);
  if (state.steps.length && time >= state.stepAt && time >= state.rootUntil && !state.strikes.length) {
    if (hittable(odin)) begin(town, beast, state);
    else {
      state.steps = [];
      state.held = null;
      if (!busy(state, time)) state.next = Math.max(state.next, time + pauseOf(beast));
    }
    if (state.steps.length) state.stepAt = Math.max(state.rootUntil, ...state.strikes.map((s) => s.lands), time) + state.steps[0].gap;
  } else if (!busy(state, time) && time >= state.next && open && hittable(odin)) {
    const chosen = choose(town, beast, state);
    if (chosen) {
      state.steps = chosen.steps;
      state.pattern = chosen.id;
      begin(town, beast, state);
      if (state.steps.length) state.stepAt = Math.max(state.rootUntil, ...state.strikes.map((s) => s.lands), time) + state.steps[0].gap;
    }
  }
  return time < state.rootUntil;
}
/** Burning ground left by a fire pattern: whoever stands in it loses a little and burns. */
function burn(town: PatternTown, beast: Monster, state: PatternState): void {
  if (!state.burning.length) return;
  const odin = odinOf(town);
  for (const ground of state.burning) {
    if (town.time < ground.next) continue;
    ground.next += groundRules.tick;
    for (const p of town.folk) {
      if (!hittable(p) || !insideShape(ground.shape, p.position)) continue;
      const share = p === odin ? groundRules.odin : groundRules.child / Math.max(1, p.vitalityMultiplier());
      p.health = f(p.health - share);
      strikeWithFamily(town, beast, p, share);
      if (p.health <= 0) town.strikeDown(p, 'Burned on the ground', p.name + ' burned');
    }
  }
  state.burning = state.burning.filter((g) => g.until > town.time);
}
/** What a boss's patterns are doing now, for the studies that time them. */
export const patternStateOf = (beast: Monster): Readonly<PatternState> | undefined => states.get(beast);
