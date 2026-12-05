// A raider's blow lands only on whom it actually reaches (the user, 2026-12-05: "it seems HP goes down even though the
// enemy's projectile did not hit. For both ranged and melee, make damage be taken only when actually hit by the
// projectile or the attack"). A melee blow winds up a moment, taken out of its pause so its blows a second are
// unchanged, and lands at its contact only on one of Odin's still within its reach; a shot flies from its loose to
// where its mark stood and hurts the first of Odin's whose body is there when it arrives, else it lands on the ground.
// Deterministic and kept in memory only: a load drops every shot in flight and every wind-up.
import { distance, sub, type Point } from './geometry';
import { MonsterRank } from './combat-events';
import { isOdin } from './odin-identity';
import { Family, familyOf } from './campaign-steps';
import type { Monster, Person } from './person';
import type { TownState } from './town-state';
import { actionTick, shotFlight, swingRules } from './swing';
import { biteBegins, biteLands, type BiteTown, type Breed } from './town-monsters';
import { contactReach } from './monster-engagement';
import { peopleNear } from './nearby-units';
import { belongsToFaction } from './faction';
import { burnGround, slowStruck } from './foe-skills';

export const foeStrikeRules = {
  /** Seconds from a melee blow's start to its contact, by rank; never more than `most` of its pause. */
  windup: { [MonsterRank.Grunt]: 0.16, [MonsterRank.Swarmer]: 0.12, [MonsterRank.Stalker]: 0.12, [MonsterRank.Brute]: 0.3, [MonsterRank.Guardian]: 0.3 } as Partial<Record<MonsterRank, number>>,
  windupPlain: 0.16,
  most: 0.45,
  /** Tiles past its bite at which a mark still takes the blow at the contact: the fight's own margin. */
  margin: swingRules.margin,
  /** Tiles from where a shot lands within which a body takes it: a tree child's, and Odin's a little larger. */
  body: 0.35,
  odinBody: 0.45,
  /** An enemy shot flies at this share of an arrow's pace (`shotFlight`): never faster than Odin's side's. */
  pace: 1,
  /** Shots in flight at most; past it a shot lands at once on its mark, as every shot did before. */
  mostShots: 40,
  /** Seconds a shot that missed is told to the picture. */
  missSeconds: 1,
};
/** For the studies: false lands every raider's blow and shot at once, as before 2026-12-05. */
export const foeStrikeSwitch = { real: true };
export type FoeShotKind = 'spit' | 'fire' | 'ice';
export interface FoeShot {
  shooter: Monster;
  /** The one it was aimed at, or -1. */
  mark: number;
  kind: FoeShotKind;
  family: Family;
  from: Point;
  /** Where its mark stood at the loose: where it lands. */
  to: Point;
  loosed: number;
  lands: number;
  breed: Breed;
  power: number;
  /** A fire arrow's burning ground, by the raider's own bite. */
  burn?: number;
}
interface Windup {
  mark: Person;
  start: number;
  contact: number;
  /** Its bite's reach: how near its mark stood when it began, at least a bite's. */
  reach: number;
  breed: Breed;
  power: number;
}
interface Strikes {
  shots: FoeShot[];
  missed: { shot: FoeShot; at: number }[];
  tally: { shotHits: number; shotMisses: number; blowHits: number; blowMisses: number; shotsMost: number };
}
const towns = new WeakMap<TownState, Strikes>();
const windups = new WeakMap<Monster, Windup>();
const strikesOf = (town: TownState): Strikes => {
  let s = towns.get(town);
  if (!s) towns.set(town, (s = { shots: [], missed: [], tally: { shotHits: 0, shotMisses: 0, blowHits: 0, blowMisses: 0, shotsMost: 0 } }));
  return s;
};
/** Enemy shots in flight, for the picture. */
export const foeShotsInFlight = (town: TownState): readonly FoeShot[] => towns.get(town)?.shots ?? [];
/** Enemy shots that lately landed on the ground, for the picture. */
export const foeShotsMissed = (town: TownState): readonly { shot: FoeShot; at: number }[] => towns.get(town)?.missed ?? [];
/** Hits and misses since the town was made; for the studies. */
export const foeStrikeTally = (town: TownState): Strikes['tally'] => strikesOf(town).tally;
/** A raider's melee wind-up under way: its start and its contact, for the picture. */
export function foeWindup(town: TownState, beast: Monster): { start: number; contact: number } | undefined {
  const w = windups.get(beast);
  return w && town.time < w.contact ? w : undefined;
}
const hittable = (beast: Monster) => (p: Person): boolean =>
  p.health > 0 && p.downedAt < 0 && !p.inside && (!beast.raider || belongsToFaction(p));

/** A melee blow begins at `mark`, in place to take it: its rhythm starts now and it lands at its contact. */
export function beginFoeBlow(town: BiteTown, beast: Monster, mark: Person, breed: Breed, power: number): void {
  if (!foeStrikeSwitch.real) {
    biteLands(town, beast, mark, breed, power * biteBegins(town, beast, mark, breed));
    return;
  }
  const last = beast.swingAt, tempo = biteBegins(town, beast, mark, breed),
    period = beast.ready - town.time,
    wind = Math.min(foeStrikeRules.windup[beast.rank] ?? foeStrikeRules.windupPlain, period * foeStrikeRules.most);
  // The figure's dart forward is stamped at the contact (`swingAt`), its draw-back read from the wind-up.
  beast.swingAt = last;
  windups.set(beast, {
    mark, start: town.time, contact: town.time + actionTick(wind), breed, power: power * tempo,
    reach: Math.max(contactReach, distance(beast.position, mark.position)),
  });
}
/**
 * Plays `beast`'s wind-up on: true while it lasts (it stands, turned to its mark). At the contact it lands on its mark
 * if still within its reach and the margin, else on another of Odin's within that reach in front of it, else it misses.
 */
export function stepFoeBlow(town: BiteTown, beast: Monster): boolean {
  const w = windups.get(beast);
  if (!w) return false;
  if (town.time < w.contact - 1e-6) return true;
  windups.delete(beast);
  beast.swingAt = town.time;
  const reach = w.reach + foeStrikeRules.margin, ok = hittable(beast),
    tally = strikesOf(town).tally;
  let victim: Person | undefined = ok(w.mark) && distance(beast.position, w.mark.position) <= reach ? w.mark : undefined;
  if (!victim) {
    const ahead = sub(w.mark.position, beast.position);
    let gap = Infinity;
    for (const p of peopleNear(town, beast.position, reach, ok, true)) {
      const d = distance(beast.position, p.position);
      if (d <= reach && d < gap && (p.position.x - beast.position.x) * ahead.x + (p.position.y - beast.position.y) * ahead.y > 0) (gap = d), (victim = p);
    }
  }
  if (!victim) {
    ++tally.blowMisses;
    return false;
  }
  ++tally.blowHits;
  biteLands(town, beast, victim, w.breed, w.power);
  return false;
}
/** Looses `beast`'s shot at `mark`: it flies to where the mark stands now and lands a flight later. */
export function looseFoeShot(town: BiteTown, beast: Monster, mark: Person, breed: Breed, power: number, kind: FoeShotKind = 'spit', burn?: number): void {
  const tempo = biteBegins(town, beast, mark, breed), s = strikesOf(town);
  if (s.shots.length >= foeStrikeRules.mostShots || !foeStrikeSwitch.real) {
    biteLands(town, beast, mark, breed, power * tempo, false, true);
    if (kind === 'ice') slowStruck(town, mark);
    if (kind === 'fire') burnGround(town, mark.position, beast, breed, burn ?? power);
    return;
  }
  aimFoeShot(town, beast, mark, mark.position, breed, power * tempo, kind);
  if (burn !== undefined) s.shots[s.shots.length - 1].burn = burn;
}
/** A shot at a spot on the ground (a fan's glob beside its mark); `mark` the one aimed at, if any. */
export function aimFoeShot(town: TownState, beast: Monster, mark: Person | null, to: Point, breed: Breed, power: number, kind: FoeShotKind): void {
  if (!foeStrikeSwitch.real) {
    if (mark) biteLands(town as BiteTown, beast, mark, breed, power, false, true);
    return;
  }
  const s = strikesOf(town), flight = shotFlight(beast.position, to, foeStrikeRules.pace);
  s.shots.push({
    shooter: beast, mark: mark?.id ?? -1, kind, family: familyOf(town, beast), from: { ...beast.position }, to: { ...to },
    loosed: town.time, lands: town.time + actionTick(flight), breed, power,
  });
  s.tally.shotsMost = Math.max(s.tally.shotsMost, s.shots.length);
}
/** Once a tick: shots whose flight is over hurt the first of Odin's whose body is where they land, else hit the ground. */
export function landFoeShots(town: BiteTown): void {
  const s = towns.get(town);
  if (!s) return;
  if (s.missed.length) s.missed = s.missed.filter((m) => town.time - m.at < foeStrikeRules.missSeconds);
  if (!s.shots.length) return;
  let kept = 0;
  const due: FoeShot[] = [];
  for (const shot of s.shots) {
    if (town.time < shot.lands - 1e-6) s.shots[kept++] = shot;
    else due.push(shot);
  }
  s.shots.length = kept;
  for (const shot of due) {
    const ok = hittable(shot.shooter), body = (p: Person) => (isOdin(p) ? foeStrikeRules.odinBody : foeStrikeRules.body);
    let victim: Person | undefined, gap = Infinity;
    for (const p of peopleNear(town, shot.to, foeStrikeRules.odinBody, ok, true)) {
      const d = distance(p.position, shot.to);
      if (d > body(p)) continue;
      // The one it was aimed at takes it while it is there; else whoever stands nearest the landing.
      const rank = p.id === shot.mark ? -1 : d;
      if (rank < gap) (gap = rank), (victim = p);
    }
    if (shot.kind === 'fire') burnGround(town, shot.to, shot.shooter, shot.breed, shot.burn ?? shot.power);
    if (!victim) {
      ++s.tally.shotMisses;
      s.missed.push({ shot, at: town.time });
      continue;
    }
    ++s.tally.shotHits;
    biteLands(town, shot.shooter, victim, shot.breed, shot.power, false, true, shot.from);
    if (shot.kind === 'ice') slowStruck(town, victim);
  }
}
