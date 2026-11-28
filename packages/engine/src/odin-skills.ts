// Odin's own skills in a tree-born game: Gungnir thrown along a line, the Allfather's call that heartens the tree
// children near him, and roots that hold a cluster of enemies where it stands. Nothing here is saved.
import { CombatCue, MonsterRank } from './combat-events';
import { dungeonAttackProblem, strikeDungeon } from './dungeon-siege';
import { gateCenter } from './gate-progression';
import { Footprint, add, distance, normalized, scale, sub, type Point } from './geometry';
import { f32 as f, lround } from './numeric';
import { bandRules } from './odin-band';
import { odinOf } from './odin-identity';
import type { Monster, Person } from './person';
import { StrikeKind } from './skill-catalog';
import { isSprout, treeBornGame } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';

export type OdinSkillId = 'gungnir' | 'call' | 'roots';
/** Every number of Odin's skills. Lengths are tiles, times are seconds. */
export const odinSkillRules = {
  gungnir: {
    level: 2,
    cooldown: 4,
    range: 9,
    /** How far to either side of its line the spear strikes. */
    halfWidth: 0.45,
    /** The flight out over the whole range, and the way back to his hand. */
    out: 0.45,
    back: 0.2,
    /** Odin's own blow times this, and this much more for every level above the one that opens it. */
    power: 2.5,
    perLevel: 0.25,
  },
  call: {
    level: 4,
    cooldown: 40,
    radius: 7,
    duration: 8,
    /** A heartened tree child's blow, the wait between its blows and its pace back to Odin. */
    strength: 1.4,
    pause: 0.65,
    run: 1.6,
    /** The front crosses the radius in this time. */
    front: 0.48,
  },
  roots: {
    level: 7,
    cooldown: 14,
    reach: 7,
    radius: 1.6,
    hold: 3.5,
    /** A guardian is held this share of the time. */
    guardian: 0.5,
    rise: 0.22,
    sink: 0.23,
    /** A held enemy still bites whoever stands this close. */
    bite: 0.9,
  },
};
export interface OdinSkillSpec {
  id: OdinSkillId;
  /** 0, 1, 2: the keys 1, 2 and 3. */
  slot: number;
  name: string;
  description: string;
  /** The notice when Odin's level opens it. */
  opened: string;
  level: number;
  cooldown: number;
}
export const odinSkills: readonly OdinSkillSpec[] = [
  {
    id: 'gungnir',
    slot: 0,
    name: 'Gungnir',
    description: 'Odin throws his spear in a straight line. It strikes every enemy on its way and comes back to his hand.',
    opened: 'Odin can now throw Gungnir.',
    level: odinSkillRules.gungnir.level,
    cooldown: odinSkillRules.gungnir.cooldown,
  },
  {
    id: 'call',
    slot: 1,
    name: "The Allfather's Call",
    description: 'For a short while the tree children near Odin strike harder and quicker, and stragglers of his band run to him.',
    opened: "Odin can now give the Allfather's Call.",
    level: odinSkillRules.call.level,
    cooldown: odinSkillRules.call.cooldown,
  },
  {
    id: 'roots',
    slot: 2,
    name: 'Roots',
    description: 'Roots come out of the ground and hold a cluster of enemies where it stands for a few seconds.',
    opened: 'Odin can now call roots out of the ground.',
    level: odinSkillRules.roots.level,
    cooldown: odinSkillRules.roots.cooldown,
  },
];
export const odinSkill = (id: OdinSkillId): OdinSkillSpec => odinSkills.find((spec) => spec.id === id)!;

/** One enemy on the spear's line: struck at `at`, where it stood. `damage` is in tenths, 0 until the blow lands. */
export interface SpearStrike {
  creature: number;
  at: number;
  to: Point;
  damage: number;
  landed: boolean;
}
/** One enemy the roots took: held where it stands until `until`. */
export interface RootHold {
  creature: number;
  at: Point;
  until: number;
  guardian: boolean;
}
/** A use of one of Odin's skills, for the renderer, the HUD and the sound. Kept for a few seconds. */
export interface OdinCast {
  serial: number;
  skill: OdinSkillId;
  /** Town clock seconds of the cast. */
  at: number;
  /** Where Odin stood. */
  from: Point;
  /** Gungnir: the far end of the flight. Roots: the middle of the circle. The call: where Odin stood. */
  to: Point;
  /** Ground radius of the call and of the roots, else 0. */
  radius: number;
  /** When the whole cast is over: the spear back in his hand, the call's bonus gone, the last root sunk. */
  ends: number;
  /** Gungnir: the spear turns back at this time. */
  turns: number;
  /** Gungnir: every enemy on the line, nearest first. */
  struck: SpearStrike[];
  /** Gungnir: the hostile dungeon whose structure the line met (the flight ends there), or -1. */
  gate: number;
  /** Gungnir: damage dealt so far, in tenths like a blow's. */
  total: number;
  /** The call: the tree children that took heart. */
  heartened: number[];
  /** Roots: every enemy held. */
  held: RootHold[];
  /** Aimed by the player's pointer rather than by itself. */
  aimed: boolean;
}
class OdinSkillState {
  readyAt: Record<OdinSkillId, number> = { gungnir: 0, call: 0, roots: 0 };
  casts: OdinCast[] = [];
  nextCast = 0;
  /** Tree children under the call, until these clock times. */
  heartened = new Map<number, number>();
  held = new Map<number, RootHold>();
  /** Odin's level when last looked at, to tell a skill that has just opened. */
  level = -1;
  /** Opened and not yet looked at or used. */
  fresh = new Set<OdinSkillId>();
}
const states = new WeakMap<TownState, OdinSkillState>();
function stateOf(town: TownState): OdinSkillState {
  let state = states.get(town);
  if (!state) states.set(town, (state = new OdinSkillState()));
  return state;
}
const castSeconds = 3;

/** Odin has skills of his own only where his people are tree children. */
export const odinSkillsPlayed = (town: TownState): boolean => treeBornGame(town) && !!odinOf(town);

export interface OdinSkillView extends OdinSkillSpec {
  /** Odin's level is too low for it yet. */
  locked: boolean;
  ready: boolean;
  /** Seconds until it can be used again. */
  remaining: number;
  /** Its effect is running right now. */
  active: boolean;
  /** It has just opened and the player has not looked at it yet. */
  fresh: boolean;
}
/** The three skills as the dock shows them; empty where Odin has none. */
export function odinSkillViews(town: TownState): OdinSkillView[] {
  const odin = odinOf(town);
  if (!odin || !odinSkillsPlayed(town)) return [];
  const state = stateOf(town);
  return odinSkills.map((spec) => {
    const locked = odin.level < spec.level,
      remaining = Math.max(0, state.readyAt[spec.id] - town.time);
    return {
      ...spec,
      locked,
      ready: !locked && remaining <= 0,
      remaining,
      active: state.casts.some((cast) => cast.skill === spec.id && town.time < cast.ends),
      fresh: state.fresh.has(spec.id),
    };
  });
}
/** The player has looked at a newly opened skill: its mark goes. */
export function odinSkillSeen(town: TownState, id: OdinSkillId): void {
  stateOf(town).fresh.delete(id);
}
/** The uses of the last few seconds, oldest first. */
export const odinCasts = (town: TownState): readonly OdinCast[] => states.get(town)?.casts ?? [];

/** An enemy Odin's skills act on: a live monster in the open, and a giant only once it is roused. */
const enemy = (m: Monster): boolean =>
  m.health > 0 && !m.insideLair && m.pen < 0 && m.animal === null && (!m.giant() || m.angry);
const structureOf = (town: TownState, gate: number): Footprint => new Footprint(gateCenter(town.world.dungeons()[gate]), 1);

interface SpearLine {
  to: Point;
  /** Enemies on the line with how far along it they stand, nearest first. */
  on: { beast: Monster; along: number }[];
  gate: number;
  reach: number;
}
/** What a throw from `from` along `way` would meet: the flight ends at a hostile dungeon's structure. */
function spearLine(town: TownState, from: Point, way: Point): SpearLine {
  const rules = odinSkillRules.gungnir,
    dir = normalized(way);
  let reach = rules.range,
    gate = -1;
  town.world.dungeons().forEach((_, index) => {
    if (dungeonAttackProblem(town, index)) return;
    const box = structureOf(town, index);
    if (distance(box.center, from) > rules.range + 2) return;
    for (let along = 0.2; along < reach; along += 0.2)
      if (box.contains(add(from, scale(dir, along)), rules.halfWidth * 0.5)) {
        reach = along;
        gate = index;
        break;
      }
  });
  const on: SpearLine['on'] = [];
  for (const beast of town.beasts) {
    if (!enemy(beast)) continue;
    const gap = sub(beast.position, from),
      along = gap.x * dir.x + gap.y * dir.y;
    if (along < 0 || along > reach) continue;
    if (Math.abs(gap.x * dir.y - gap.y * dir.x) <= rules.halfWidth) on.push({ beast, along });
  }
  on.sort((a, b) => a.along - b.along || a.beast.id - b.beast.id);
  return { to: add(from, scale(dir, reach)), on, gate, reach };
}
/** Without a pointer the spear aims itself: the line from Odin through the most enemies, else at a dungeon in reach. */
export function gungnirAim(town: TownState): Point | null {
  const odin = odinOf(town);
  if (!odin) return null;
  const rules = odinSkillRules.gungnir;
  let best: { at: Point; count: number; gap: number } | null = null;
  for (const beast of town.beasts) {
    const gap = distance(beast.position, odin.position);
    if (!enemy(beast) || gap > rules.range || gap < 0.05) continue;
    const count = spearLine(town, odin.position, sub(beast.position, odin.position)).on.length;
    if (!best || count > best.count || (count === best.count && gap < best.gap)) best = { at: { ...beast.position }, count, gap };
  }
  if (best) return best.at;
  let gate: Point | null = null;
  town.world.dungeons().forEach((_, index) => {
    const center = structureOf(town, index).center;
    if (!dungeonAttackProblem(town, index) && distance(center, odin.position) <= rules.range && (!gate || distance(center, odin.position) < distance(gate, odin.position)))
      gate = center;
  });
  return gate;
}
/** Without a pointer the roots come up under the thickest cluster in reach. */
export function rootsAim(town: TownState): Point | null {
  const odin = odinOf(town);
  if (!odin) return null;
  const rules = odinSkillRules.roots,
    near = town.beasts.filter((m) => enemy(m) && distance(m.position, odin.position) <= rules.reach + rules.radius);
  let best: { at: Point; count: number; gap: number } | null = null;
  for (const beast of near) {
    const gap = distance(beast.position, odin.position);
    if (gap > rules.reach) continue;
    let count = 0;
    for (const other of near) if (distance(other.position, beast.position) <= rules.radius) ++count;
    if (!best || count > best.count || (count === best.count && gap < best.gap)) best = { at: { ...beast.position }, count, gap };
  }
  return best?.at ?? null;
}
function rouse(m: Monster, odin: Person): void {
  if (!m.raider) m.angry = true;
  if (m.giant()) m.provokedBy = odin.id;
}
function newCast(town: TownState, skill: OdinSkillId, from: Point, to: Point, aimed: boolean): OdinCast {
  const state = stateOf(town),
    cast: OdinCast = {
      serial: state.nextCast++,
      skill,
      at: town.time,
      from: { ...from },
      to: { ...to },
      radius: 0,
      ends: town.time,
      turns: town.time,
      struck: [],
      gate: -1,
      total: 0,
      heartened: [],
      held: [],
      aimed,
    };
  state.casts.push(cast);
  state.readyAt[skill] = town.time + odinSkill(skill).cooldown;
  state.fresh.delete(skill);
  return cast;
}
function throwGungnir(town: Town, odin: Person, target: Point | undefined): boolean {
  const rules = odinSkillRules.gungnir,
    aim = target ?? gungnirAim(town);
  if (!aim || distance(aim, odin.position) < 0.05) return false;
  const line = spearLine(town, odin.position, sub(aim, odin.position)),
    speed = rules.range / rules.out,
    cast = newCast(town, 'gungnir', odin.position, line.to, !!target);
  cast.turns = town.time + line.reach / speed;
  cast.ends = cast.turns + rules.back;
  cast.gate = line.gate;
  cast.struck = line.on.map(({ beast, along }) => ({
    creature: beast.id,
    at: town.time + along / speed,
    to: { ...beast.position },
    damage: 0,
    landed: false,
  }));
  // While the spear is away he has nothing to strike with.
  odin.ready = Math.max(odin.ready, cast.ends);
  odin.swingAt = town.time;
  town.engage(odin);
  return true;
}
function giveCall(town: Town, odin: Person): boolean {
  const rules = odinSkillRules.call,
    state = stateOf(town),
    cast = newCast(town, 'call', odin.position, odin.position, false);
  cast.radius = rules.radius;
  cast.ends = town.time + rules.duration;
  for (const p of town.folk) {
    if (!isSprout(p) || p.health <= 0 || p.downedAt >= 0 || p.inside || p.faction !== odin.faction) continue;
    // The band hears him from wherever it has fallen behind.
    if (distance(p.position, odin.position) > rules.radius && !town.band.follows(p.id)) continue;
    state.heartened.set(p.id, cast.ends);
    cast.heartened.push(p.id);
  }
  return true;
}
function raiseRoots(town: Town, odin: Person, target: Point | undefined): boolean {
  const rules = odinSkillRules.roots,
    state = stateOf(town),
    aim = target ?? rootsAim(town);
  if (!aim) return false;
  const gap = distance(aim, odin.position),
    at = gap > rules.reach ? add(odin.position, scale(sub(aim, odin.position), rules.reach / gap)) : aim,
    cast = newCast(town, 'roots', odin.position, at, !!target);
  cast.radius = rules.radius;
  for (const beast of town.beasts) {
    if (!enemy(beast) || beast.rank === MonsterRank.Den || distance(beast.position, at) > rules.radius) continue;
    const guardian = beast.rank === MonsterRank.Guardian,
      hold: RootHold = {
        creature: beast.id,
        at: { ...beast.position },
        until: town.time + rules.rise + rules.hold * (guardian ? rules.guardian : 1),
        guardian,
      };
    rouse(beast, odin);
    beast.path = [];
    state.held.set(beast.id, hold);
    cast.held.push(hold);
  }
  cast.ends = cast.held.reduce((latest, hold) => Math.max(latest, hold.until), town.time + rules.rise) + rules.sink;
  if (cast.held.length) town.engage(odin);
  return true;
}
/**
 * Odin uses a skill. `target` is where the player points; without it the skill aims itself. False when it is not
 * open or not ready, Odin cannot act, or a self-aimed skill finds nothing in reach.
 */
export function castOdinSkill(town: Town, id: OdinSkillId, target?: Point): boolean {
  const odin = odinOf(town),
    spec = odinSkill(id);
  if (!odin || !odinSkillsPlayed(town) || odin.level < spec.level) return false;
  if (odin.health <= 0 || odin.downedAt >= 0 || odin.inside || town.time < stateOf(town).readyAt[id]) return false;
  const done =
    id === 'gungnir' ? throwGungnir(town, odin, target) : id === 'call' ? giveCall(town, odin) : raiseRoots(town, odin, target);
  if (done) town.emit(CombatCue.Ability, odin.position, { person: odin.id, text: spec.name, byHand: true });
  return done;
}
/** Lands the spear's blows as it passes, ends holds and the call, and tells of a skill Odin's level has opened. */
export function stepOdinSkills(town: Town): void {
  const odin = odinOf(town);
  if (!odin) return;
  const state = stateOf(town),
    now = town.time;
  if (state.level < 0) state.level = odin.level;
  else if (odin.level > state.level) {
    if (odinSkillsPlayed(town))
      for (const spec of odinSkills)
        if (spec.level > state.level && spec.level <= odin.level) {
          town.notify(spec.opened);
          state.fresh.add(spec.id);
        }
    state.level = odin.level;
  }
  if (!state.casts.length && !state.held.size && !state.heartened.size) return;
  const rules = odinSkillRules.gungnir;
  for (const cast of state.casts) {
    if (cast.skill !== 'gungnir') continue;
    const blow = f(town.blowStrength(odin) * (rules.power + rules.perLevel * Math.max(0, odin.level - rules.level)));
    for (const strike of cast.struck) {
      if (strike.landed || now < strike.at) continue;
      strike.landed = true;
      const beast = town.creature(strike.creature);
      if (!beast || !enemy(beast)) continue;
      const damage = town.blowAgainst(beast, blow);
      rouse(beast, odin);
      strike.to = { ...beast.position };
      strike.damage = lround(f(damage * 10));
      cast.total += strike.damage;
      town.blows.push({
        serial: town.nextBlow++,
        from: { ...cast.from },
        to: { ...beast.position },
        creature: beast.id,
        damage: strike.damage,
        onPerson: false,
        ranged: true,
        at: now,
        person: odin.id,
        attacker: odin.id,
        strike: StrikeKind.Pierce,
        primary: true,
      });
      town.hurtCreature(beast, damage, odin);
    }
    if (cast.gate >= 0 && now >= cast.turns) {
      const gate = cast.gate,
        wall = structureOf(town, gate).closestPoint(cast.from);
      cast.gate = -1;
      cast.total += Math.round(blow * 10);
      strikeDungeon(town, odin, gate, blow, wall, true, StrikeKind.Pierce);
    }
  }
  state.casts = state.casts.filter((cast) => now < cast.ends + castSeconds);
  for (const [id, hold] of state.held) if (now >= hold.until || !town.creature(id)) state.held.delete(id);
  for (const [id, until] of state.heartened) if (now >= until) state.heartened.delete(id);
}

/** True while Gungnir is out of Odin's hand. */
export function spearAway(town: TownState): boolean {
  return odinCasts(town).some((cast) => cast.skill === 'gungnir' && town.time < cast.ends);
}
/** True while the roots hold this monster where it stands. */
export function heldByRoots(town: TownState, beast: Monster): boolean {
  const hold = states.get(town)?.held.get(beast.id);
  return !!hold && town.time < hold.until;
}
/** After the crowd has shoved: a held monster is exactly where the roots took it. */
export function pinRooted(town: TownState): void {
  const state = states.get(town);
  if (!state?.held.size) return;
  for (const beast of town.beasts) {
    const hold = state.held.get(beast.id);
    if (hold && town.time < hold.until) beast.position = { ...hold.at };
  }
}
/** Whom a held monster can still bite: the nearest of `prey` standing right beside it. */
export function besideRoots(beast: Monster, prey: readonly Person[]): Person | null {
  let best: Person | null = null,
    nearest = odinSkillRules.roots.bite;
  for (const p of prey) {
    const gap = distance(p.position, beast.position);
    if (gap < nearest || (gap === nearest && best && p.id < best.id)) {
      best = p;
      nearest = gap;
    }
  }
  return best;
}
/** True while the Allfather's call lifts this tree child. */
export function heartened(town: TownState, p: Person): boolean {
  return (states.get(town)?.heartened.get(p.id) ?? -1) > town.time;
}
/** The call's share in a blow's strength and in the wait before the next blow. */
export const callStrength = (town: TownState, p: Person): number => (heartened(town, p) ? odinSkillRules.call.strength : 1);
export const callPause = (town: TownState, p: Person): number => (heartened(town, p) ? odinSkillRules.call.pause : 1);
/** A heartened follower of the band that has fallen behind runs back to Odin. */
export function callPace(town: TownState, p: Person): number {
  if (!heartened(town, p) || !town.band.follows(p.id)) return 1;
  const odin = odinOf(town);
  return odin && distance(p.position, odin.position) > bandRules.leash ? odinSkillRules.call.run : 1;
}
/**
 * The clock time the call's front passed under this tree child, or -1 when no call of the last seconds reached it:
 * a figure lifts its prop for a moment from then.
 */
export function callReached(town: TownState, p: Person): number {
  const casts = odinCasts(town);
  for (let i = casts.length - 1; i >= 0; --i) {
    const cast = casts[i];
    if (cast.skill !== 'call' || !cast.heartened.includes(p.id)) continue;
    const share = Math.min(1, distance(p.position, cast.from) / cast.radius);
    return cast.at + share * odinSkillRules.call.front;
  }
  return -1;
}
