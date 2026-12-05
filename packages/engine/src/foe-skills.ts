// One simple skill for every kind of common raider (the user, 2026-12-05: "And the enemy units — the common mobs too —
// I'd like each to have one skill. Even something simple is fine.", then "For example fire arrow / ice arrow. Melee: a
// charge. The skeletons: revive once (the skeleton just collapses, and 1 second later stands up again). Bugs → multiply:
// one bug becomes 2. And the common mobs' area skills don't seem to need an indicator."). Bosses keep their patterns.
// Each is used by itself on its own cooldown, with the body's own wind-up as its only tell (no mark on the ground), and
// its damage is a multiple of the raider's own bite (`monsterBite`). Deterministic, kept in memory only: a load starts
// every cooldown afresh.
import { add, distance, normalized, point, rotated, scale, sub, type Point } from './geometry';
import { hash01, f32 as f } from './numeric';
import { DungeonKind } from './world-types';
import { CombatCue, MonsterRank } from './combat-events';
import { Monster, type Person } from './person';
import type { TownState } from './town-state';
import { monsterBite, lairKind, type BiteTown, type Breed } from './town-monsters';
import { Family, FoeArms, FoeBody, familyOf, foeLook, strikeWithFamily } from './campaign-steps';
import { isBoss } from './boss-raids';
import { rankRules } from './monster-ranks';
import { withinSight } from './play-area';
import { raidRoom } from './raid-progression';
import { roundReached } from './battle-state';
import { pushAway } from './combat-shove';
import { peopleNear } from './nearby-units';
import { aimFoeShot, looseFoeShot } from './foe-strikes';
import { biteBegins } from './town-monsters';

export enum FoeSkill {
  None,
  /** A short straight rush at its mark on the ground, struck a little harder on arrival (a fire man's burns). */
  Charge,
  /** The pack's leap onto its mark (hounds and wolves; a fire wolf leaves burning ground behind it). */
  Pounce,
  /** A flitter's swoop through its mark and past it; no blow lands on it while it swoops. */
  Dive,
  /** A brute's slam round itself. */
  Slam,
  FrostStomp,
  MagmaStomp,
  /** A spitter's three globs in a narrow fan. */
  TripleSpit,
  FireArrow,
  IceArrow,
  /** A skeleton felled falls into its bones and stands up again once. */
  Revive,
  /** A creeper becomes two, once. */
  Split,
}
export const foeSkillRules = {
  /** Seconds between two uses by one raider, the first a share of it after it comes into a fight (by its id). */
  cooldown: { least: 6, most: 10 },
  /** On days 1 and 2 the cooldown is this many times as long, so the first battles stay simple. */
  earlyDays: 2,
  earlySlow: 2,
  /** At most this many casts begin across the horde in one second. */
  perSecond: 8,
  /** `contact`: how far past where it stops short its blow still meets the mark's body. */
  charge: { from: 2, to: 4, windup: 0.3, speed: 7, power: 1.6, push: 0.35, short: 0.55, contact: 0.25 },
  dive: { from: 1.2, to: 3.2, windup: 0.2, speed: 6, power: 1.4, past: 0.6 },
  slam: { windup: 0.9, radius: 1.1, power: 1.5, push: 0.4 },
  stomp: { windup: 1.0, radius: 1.3, power: 1.2, push: 0.25 },
  spit: { power: 0.64, fan: 0.5 },
  arrow: { windup: 0.5, power: 1.2, patch: 0.6, patchSeconds: 2, burnEvery: 0.5 },
  /** A frost stomp or an ice arrow slows the struck to this share of its pace for these seconds. */
  slow: { pace: 0.45, seconds: 2 },
  /** A skeleton stands up after this long with this share of its full health; meanwhile it takes no blow. Every blow on
   * a skeleton that has not yet stood up again counts `takes` times (1: the user asked for the days a little harder). */
  revive: { after: 1, share: 0.4, takes: 1 },
  /** A creeper splits once after this many seconds alive (by its id); the new one has the health it has then. */
  split: { least: 6, most: 10, aside: 0.5 },
  /** Lift of a leap, as a share of the figure's height; the picture reads it (`foeLift`). */
  leap: 0.55,
  mostPatches: 16,
};
/** For the studies: how far each charge's or pounce's mark stood from its body when struck. */
export const foeContacts: number[] = [];
/** For the studies: false turns every common raider's skill off. */
export const foeSkillSwitch = { on: true };

export interface FoeCast {
  serial: number;
  skill: FoeSkill;
  creature: number;
  family: Family;
  /** Clock times: its wind-up began, it lands (or the dash arrives), it ends. */
  start: number;
  contact: number;
  end: number;
  from: Point;
  to: Point;
  radius: number;
  /** Where its globs or arrows land. */
  marks: Point[];
  /** True for a leaping charge (wolves, hounds, a flitter's dive). */
  leaps: boolean;
}
interface Acting {
  cast: FoeCast;
  mark: Person | null;
  done: boolean;
}
interface Own {
  next: number;
  acting?: Acting;
  /** A skeleton's fall: when it fell, or -1; `used` once it has stood up. */
  fell: number;
  used: boolean;
  split: boolean;
}
interface Patch {
  at: Point;
  until: number;
  beast: Monster;
  bite: number;
  next: number;
}
interface TownSkills {
  serial: number;
  begun: number[];
  casts: FoeCast[];
  patches: Patch[];
  slowed: WeakMap<Person, number>;
  boss: { tick: number; alive: boolean; fell: number };
}
const owns = new WeakMap<Monster, Own>();
const towns = new WeakMap<TownState, TownSkills>();
const children = new WeakSet<Monster>();
export const foeSkillTally = { casts: new Map<FoeSkill, number>(), revived: 0, split: 0 };
const tallyCast = (skill: FoeSkill): void => void foeSkillTally.casts.set(skill, (foeSkillTally.casts.get(skill) ?? 0) + 1);

const townOf = (town: TownState): TownSkills => {
  let t = towns.get(town);
  if (!t) towns.set(town, (t = { serial: 0, begun: [], casts: [], patches: [], slowed: new WeakMap(), boss: { tick: -1, alive: false, fell: -Infinity } }));
  return t;
};
const common = (beast: Monster): boolean =>
  beast.raider && beast.animal === null && !isBoss(beast) && beast.rank !== MonsterRank.Guardian && beast.rank !== MonsterRank.Den;

/** The one skill of `beast`, by its family, body, arms and rank. */
export function foeSkillOf(town: TownState, beast: Monster): FoeSkill {
  if (!common(beast)) return FoeSkill.None;
  const family = familyOf(town, beast);
  if (family === Family.Thought) {
    if (beast.rank === MonsterRank.Brute) return FoeSkill.Slam;
    if (beast.rank === MonsterRank.Spitter) return FoeSkill.TripleSpit;
    const kind = lairKind(town.world, beast);
    return kind === DungeonKind.Portal ? FoeSkill.Dive : kind === DungeonKind.Ruin ? FoeSkill.Split : kind === DungeonKind.Cave ? FoeSkill.Pounce : FoeSkill.Charge;
  }
  const look = foeLook(town, beast, family);
  if (look.body === FoeBody.Wolf) return FoeSkill.Pounce;
  if (look.body === FoeBody.Giant) {
    if (look.arms === FoeArms.Bow) return family === Family.Frost ? FoeSkill.IceArrow : FoeSkill.FireArrow;
    return family === Family.Frost ? FoeSkill.FrostStomp : FoeSkill.MagmaStomp;
  }
  if (family === Family.Frost) return FoeSkill.Revive;
  return look.arms === FoeArms.Bow ? FoeSkill.FireArrow : FoeSkill.Charge;
}
const ownOf = (town: TownState, beast: Monster): Own => {
  let o = owns.get(beast);
  if (!o) {
    const r = foeSkillRules.cooldown;
    owns.set(beast, (o = { next: town.time + (r.least + (r.most - r.least) * hash01(town.world.seed(), beast.id, 0xf0e5)) * slowness(town), fell: -1, used: false, split: false }));
  }
  return o;
};
const slowness = (town: TownState): number => (roundReached(town) <= foeSkillRules.earlyDays ? foeSkillRules.earlySlow : 1);
function cooled(town: TownState, beast: Monster, o: Own): void {
  const r = foeSkillRules.cooldown;
  o.next = town.time + (r.least + (r.most - r.least) * hash01(town.world.seed(), beast.id, Math.floor(town.time), 0xf0e6)) * slowness(town);
}
/** True when one more cast may begin this second. */
function mayBegin(town: TownState): boolean {
  const t = townOf(town);
  t.begun = t.begun.filter((at) => town.time - at < 1);
  return t.begun.length < foeSkillRules.perSecond;
}
function begin(town: TownState, beast: Monster, o: Own, skill: FoeSkill, mark: Person | null, windup: number, contact: number,
  to: Point, radius = 0, marks: Point[] = [], leaps = false): void {
  const t = townOf(town);
  t.begun.push(town.time);
  const cast: FoeCast = {
    serial: ++t.serial, skill, creature: beast.id, family: familyOf(town, beast), start: town.time,
    contact: town.time + contact, end: town.time + contact + 0.25, from: { ...beast.position }, to: { ...to }, radius, marks, leaps,
  };
  t.casts.push(cast);
  if (t.casts.length > 64) t.casts.shift();
  o.acting = { cast, mark, done: false };
  if (windup > 0) {
    // The body's own rear is its tell (`windupOf` in the picture); no mark is laid on the ground.
    beast.windupUntil = town.time + windup;
    town.emit(CombatCue.Telegraph, beast.position, { creature: beast.id, radius: 0, duration: windup, text: 'foe:' + FoeSkill[skill] });
  }
  beast.path = [];
  cooled(town, beast, o);
  tallyCast(skill);
}
const slow = (town: TownState, p: Person): void => {
  const t = townOf(town), until = town.time + foeSkillRules.slow.seconds;
  if ((t.slowed.get(p) ?? -1) < until) t.slowed.set(p, until);
};
/** The share of its pace someone of Odin's walks at: less for a moment after a frost stomp or an ice arrow. */
export const foeSlowPace = (town: TownState, p: Person): number =>
  ((towns.get(town)?.slowed.get(p) ?? -1) > town.time ? foeSkillRules.slow.pace : 1);

const odinsAt = (town: TownState, at: Point, reach: number): Person[] =>
  peopleNear(town, at, reach, (p) => p.health > 0 && p.downedAt < 0 && !p.inside && p.faction === 0, true);
const nearestOf = (beast: Monster, people: readonly Person[]): Person | undefined => {
  let best: Person | undefined, gap = Infinity;
  for (const p of people) {
    const d = distance(p.position, beast.position);
    if (d < gap) (gap = d), (best = p);
  }
  return best;
};

/**
 * One tick of `beast`'s skill, run where the raiders are stepped. True while it acts (winds up, rushes, lies fallen), so
 * it neither walks nor bites that tick.
 */
export function stepFoeSkill(town: BiteTown, beast: Monster, candidates: readonly Person[], breed: Breed, power: number): boolean {
  if (!foeSkillSwitch.on || !common(beast) || beast.health <= 0) return false;
  const skill = foeSkillOf(town, beast);
  if (skill === FoeSkill.None) return false;
  const o = ownOf(town, beast);
  stepTown(town);
  if (skill === FoeSkill.Revive) return stepRevive(town, beast, o);
  if (o.acting) return act(town, beast, o, breed, power);
  if (skill === FoeSkill.Split) {
    stepSplit(town, beast, o);
    return false;
  }
  // A raider loaded mid-rear has nothing to finish.
  if (beast.windupUntil >= 0 && !o.acting) beast.windupUntil = -1;
  if (town.time < o.next || !withinSight(town, beast.position)) return false;
  const seen = candidates.filter((p) => withinSight(town, p.position)),
    mark = nearestOf(beast, seen);
  if (!mark || !mayBegin(town)) return false;
  const gap = distance(mark.position, beast.position);
  switch (skill) {
    case FoeSkill.Charge:
    case FoeSkill.Pounce: {
      const r = foeSkillRules.charge;
      if (gap < r.from || gap > r.to) return false;
      const to = add(beast.position, scale(sub(mark.position, beast.position), (gap - r.short) / gap));
      if (!town.grid.clear(beast.position, to, Infinity, true)) return false;
      begin(town, beast, o, skill, mark, r.windup, r.windup + (gap - r.short) / r.speed, to, 0, [], skill === FoeSkill.Pounce);
      return true;
    }
    case FoeSkill.Dive: {
      const r = foeSkillRules.dive;
      if (gap < r.from || gap > r.to) return false;
      const to = add(beast.position, scale(sub(mark.position, beast.position), (gap + r.past) / gap));
      if (!town.grid.walkable(to) || !town.grid.clear(beast.position, to, Infinity, true)) return false;
      begin(town, beast, o, skill, mark, r.windup, r.windup + (gap + r.past) / r.speed, to, 0, [], true);
      return true;
    }
    case FoeSkill.Slam:
    case FoeSkill.FrostStomp:
    case FoeSkill.MagmaStomp: {
      const r = skill === FoeSkill.Slam ? foeSkillRules.slam : foeSkillRules.stomp;
      if (gap > r.radius) return false;
      begin(town, beast, o, skill, null, r.windup, r.windup, beast.position, r.radius);
      return true;
    }
    case FoeSkill.TripleSpit: {
      if (gap > rankRules.spitReach || town.time < beast.ready || !town.grid.clear(beast.position, mark.position, Infinity)) return false;
      const way = Math.atan2(mark.position.y - beast.position.y, mark.position.x - beast.position.x),
        others = seen.filter((p) => p !== mark && distance(p.position, beast.position) <= rankRules.spitReach &&
          Math.abs(angleGap(Math.atan2(p.position.y - beast.position.y, p.position.x - beast.position.x), way)) <= foeSkillRules.spit.fan)
          .sort((a, b) => distance(a.position, mark.position) - distance(b.position, mark.position)).slice(0, 2),
        struck = [mark, ...others];
      const marks = struck.map((p) => ({ ...p.position }));
      // Fewer than three marks: the rest fly to either side of the first and land on the ground.
      for (let i = marks.length; i < 3; i++)
        marks.push(add(beast.position, rotated(sub(mark.position, beast.position), (i === 1 ? 1 : -1) * foeSkillRules.spit.fan * 0.6)));
      begin(town, beast, o, skill, mark, 0, 0, mark.position, 0, marks);
      // Three globs fly to where their marks stand now; each hurts only who is there as it lands.
      const share = power * foeSkillRules.spit.power * biteBegins(town, beast, mark, breed);
      struck.forEach((p, i) => aimFoeShot(town, beast, p, marks[i], breed, share, 'spit'));
      for (let i = struck.length; i < 3; i++) aimFoeShot(town, beast, null, marks[i], breed, share, 'spit');
      o.acting!.done = true;
      return true;
    }
    case FoeSkill.FireArrow:
    case FoeSkill.IceArrow: {
      if (gap > rankRules.spitReach || !town.grid.clear(beast.position, mark.position, Infinity)) return false;
      const r = foeSkillRules.arrow;
      begin(town, beast, o, skill, mark, r.windup, r.windup, mark.position, skill === FoeSkill.FireArrow ? r.patch : 0, [{ ...mark.position }]);
      return true;
    }
  }
  return false;
}
const angleGap = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function act(town: BiteTown, beast: Monster, o: Own, breed: Breed, power: number): boolean {
  const { cast, mark } = o.acting!;
  if (town.time >= cast.end) {
    o.acting = undefined;
    return false;
  }
  if (o.acting!.done) return town.time < cast.contact + 0.15;
  const windupEnd = beast.windupUntil >= 0 ? beast.windupUntil : cast.start;
  if (town.time < windupEnd) return true;
  if (beast.windupUntil >= 0) beast.windupUntil = -1;
  switch (cast.skill) {
    case FoeSkill.Charge:
    case FoeSkill.Pounce:
    case FoeSkill.Dive: {
      const span = Math.max(1e-3, cast.contact - windupEnd), t = Math.min(1, (town.time - windupEnd) / span),
        at = add(cast.from, scale(sub(cast.to, cast.from), t));
      if (town.grid.walkable(at)) beast.position = at;
      // A dive strikes as it passes its mark; a charge as its body meets the mark, on the way or as it arrives; a pounce
      // as it lands. Nobody is struck ahead of the body.
      const reach = foeSkillRules.charge.short + foeSkillRules.charge.contact,
        passing = mark && (cast.skill === FoeSkill.Dive ? distance(at, mark.position) < 0.6 : cast.skill === FoeSkill.Charge && distance(beast.position, mark.position) <= reach);
      if (t >= 1 || passing) {
        o.acting!.done = true;
        cast.contact = town.time;
        cast.end = town.time + (cast.skill === FoeSkill.Dive ? Math.max(0.05, (1 - t) * span) : 0.25);
        if (mark && mark.health > 0 && distance(mark.position, beast.position) <= (cast.skill === FoeSkill.Dive ? 1.2 : reach)) {
          foeContacts.push(distance(mark.position, beast.position));
          const r = cast.skill === FoeSkill.Dive ? foeSkillRules.dive : foeSkillRules.charge;
          monsterBite(town, beast, mark, breed, power * r.power);
          if (cast.skill !== FoeSkill.Dive && mark.health > 0 && !mark.swing) pushAway(town, mark, beast.position, foeSkillRules.charge.push);
        }
        // A fire wolf's leap leaves the ground burning along its way.
        if (cast.skill === FoeSkill.Pounce && cast.family === Family.Fire)
          for (const k of [0.3, 0.65, 1]) burnAt(town, add(cast.from, scale(sub(beast.position, cast.from), k)), beast, breed, power);
        if (cast.skill === FoeSkill.Charge && t < 1) cast.to = { ...beast.position };
        if (cast.skill === FoeSkill.Dive && t < 1) {
          // It keeps its swoop on to the end of its line.
          o.acting!.done = false;
          o.acting!.mark = null;
        }
      }
      return true;
    }
    case FoeSkill.Slam:
    case FoeSkill.FrostStomp:
    case FoeSkill.MagmaStomp: {
      const r = cast.skill === FoeSkill.Slam ? foeSkillRules.slam : foeSkillRules.stomp;
      for (const p of odinsAt(town, beast.position, r.radius)) {
        monsterBite(town, beast, p, breed, power * r.power, true);
        if (cast.skill === FoeSkill.FrostStomp) slow(town, p);
        if (p.health > 0 && !p.swing) pushAway(town, p, beast.position, r.push);
      }
      o.acting!.done = true;
      return true;
    }
    case FoeSkill.FireArrow:
    case FoeSkill.IceArrow: {
      const r = foeSkillRules.arrow;
      if (mark && mark.health > 0 && distance(mark.position, beast.position) <= rankRules.spitReach * 1.15) {
        cast.marks = [{ ...mark.position }];
        // It flies; what it strikes and the fire it leaves are where it lands (`foe-strikes.ts`).
        looseFoeShot(town, beast, mark, breed, power * r.power, cast.skill === FoeSkill.IceArrow ? 'ice' : 'fire', power);
      } else if (cast.skill === FoeSkill.FireArrow) burnAt(town, cast.marks[0], beast, breed, power);
      o.acting!.done = true;
      return true;
    }
  }
  o.acting = undefined;
  return false;
}

function burnAt(town: TownState, at: Point, beast: Monster, breed: Breed, power: number): void {
  const t = townOf(town);
  t.patches.push({ at: { ...at }, until: town.time + foeSkillRules.arrow.patchSeconds, beast, bite: f(breed.bite * beast.strength * power), next: town.time });
  if (t.patches.length > foeSkillRules.mostPatches) t.patches.shift();
}
/** Once a tick for the whole town: the fire arrows' burning ground, and whether a boss has just fallen. */
function stepTown(town: TownState): void {
  const t = townOf(town);
  if (t.boss.tick === town.time) return;
  t.boss.tick = town.time;
  const alive = town.beasts.some((m) => m.health > 0 && isBoss(m));
  if (t.boss.alive && !alive) t.boss.fell = town.time;
  t.boss.alive = alive;
  if (!t.patches.length) return;
  t.patches = t.patches.filter((p) => p.until > town.time);
  for (const patch of t.patches) {
    if (town.time < patch.next) continue;
    patch.next = town.time + foeSkillRules.arrow.burnEvery;
    for (const p of odinsAt(town, patch.at, foeSkillRules.arrow.patch)) strikeWithFamily(town, patch.beast, p, patch.bite);
  }
}
/** Fire arrows' patches burning now, for the picture. */
export const foePatches = (town: TownState): readonly { at: Point; until: number }[] => towns.get(town)?.patches ?? [];
/** Casts begun lately, for the picture. */
export const foeCasts = (town: TownState): readonly FoeCast[] => towns.get(town)?.casts ?? [];

function stepSplit(town: BiteTown, beast: Monster, o: Own): void {
  if (o.split || children.has(beast) || beast.bornAt < 0) return;
  const r = foeSkillRules.split, due = beast.bornAt + r.least + (r.most - r.least) * hash01(town.world.seed(), beast.id, 0x5917);
  if (town.time < due) return;
  o.split = true;
  if (raidRoom(town) <= 0 || !mayBegin(town) || !withinSight(town, beast.position)) return;
  const aside = add(beast.position, rotated(point(r.aside, 0), hash01(town.world.seed(), beast.id, 0x5918) * Math.PI * 2)),
    at = town.grid.walkable(aside) && town.grid.clear(beast.position, aside, Infinity, true) ? aside : { ...beast.position };
  const m = new Monster(town.nextMonster++, beast.lair, at);
  m.raider = true;
  m.home = { ...beast.home };
  m.prey = -1;
  m.rank = beast.rank;
  m.level = beast.level;
  m.strength = beast.strength;
  m.vigor = beast.vigor;
  m.bornAt = town.time;
  m.health = beast.health;
  children.add(m);
  owns.set(m, { next: o.next, fell: -1, used: false, split: true });
  town.beasts.push(m);
  begin(town, beast, o, FoeSkill.Split, null, 0, 0, at);
  o.acting = undefined;
  ++foeSkillTally.split;
}

/** A skeleton lies in its bones from its first fall until it stands again: no blow lands, and it does nothing. */
function stepRevive(town: TownState, beast: Monster, o: Own): boolean {
  if (o.fell < 0) return false;
  if (town.time < o.fell + foeSkillRules.revive.after) return true;
  o.fell = -1;
  beast.health = f(Math.max(beast.vigor, 1e-3) * foeSkillRules.revive.share);
  beast.ready = town.time + 0.4;
  ++foeSkillTally.revived;
  return false;
}
/**
 * The damage a blow does to `beast`, before it is taken: none while a skeleton lies in its bones, and more on one that
 * has not yet stood again. Returns -1 when the blow is taken by a skeleton's first fall: it falls into its bones and
 * does not die (no kill, nothing taught, no remains). A wave of crumbling after a boss's fall fells it for good.
 */
export function foeBlowTaken(town: TownState, beast: Monster, damage: number): number {
  if (!foeSkillSwitch.on || !beast.raider || beast.animal !== null) return damage;
  const o = owns.get(beast);
  if (o && o.fell >= 0) return -1;
  // A flitter in its swoop is not there to be struck.
  if (o?.acting && o.acting.cast.skill === FoeSkill.Dive && town.time >= o.acting.cast.start + foeSkillRules.dive.windup && town.time < o.acting.cast.end) return 0;
  if (foeSkillOf(town, beast) !== FoeSkill.Revive) return damage;
  const own = ownOf(town, beast);
  if (own.used) return damage;
  const taken = f(damage * foeSkillRules.revive.takes);
  if (beast.health - taken > 0) return taken;
  const t = townOf(town);
  if (town.time - t.boss.fell < 120) return taken;
  own.used = true;
  own.fell = town.time;
  beast.health = f(1e-4);
  beast.windupUntil = -1;
  beast.path = [];
  own.acting = undefined;
  t.casts.push({
    serial: ++t.serial, skill: FoeSkill.Revive, creature: beast.id, family: familyOf(town, beast), start: town.time,
    contact: town.time + foeSkillRules.revive.after, end: town.time + foeSkillRules.revive.after + 0.3,
    from: { ...beast.position }, to: { ...beast.position }, radius: 0, marks: [], leaps: false,
  });
  tallyCast(FoeSkill.Revive);
  return -1;
}
/** How far `beast` lies in its bones (1 fallen, easing back to 0 as it stands), for the picture. */
export function foeFallen(town: TownState, beast: Monster): number {
  const o = owns.get(beast);
  if (!o || o.fell < 0) return 0;
  const age = town.time - o.fell, after = foeSkillRules.revive.after;
  return age < 0.15 ? age / 0.15 : age < after - 0.25 ? 1 : Math.max(0, (after - age) / 0.25);
}
/** How high a leaping raider is drawn now, 0 to 1 of `foeSkillRules.leap` of its height. */
export function foeLift(town: TownState, beast: Monster): number {
  const a = owns.get(beast)?.acting;
  if (!a || !a.cast.leaps) return 0;
  const windupEnd = a.cast.start + (a.cast.skill === FoeSkill.Dive ? foeSkillRules.dive.windup : foeSkillRules.charge.windup),
    span = a.cast.contact - windupEnd;
  if (town.time < windupEnd || span <= 0) return 0;
  const t = Math.min(1, (town.time - windupEnd) / span);
  return Math.sin(Math.PI * t) * (a.cast.skill === FoeSkill.Dive ? 0.5 : 1);
}
/** The direction a raider faces while it acts, for the picture. */
export const foeActingWay = (beast: Monster): Point | undefined => {
  const c = owns.get(beast)?.acting?.cast;
  return c && distance(c.to, c.from) > 0.01 ? normalized(sub(c.to, c.from)) : undefined;
};
/** For a shot that lands later (`foe-strikes.ts`): an ice arrow's slow and a fire arrow's burning ground. */
export { slow as slowStruck, burnAt as burnGround };
