// A giant's war cry. The user, 2026-12-03: "giant -> the giant's shout -> the giant's sound -> a buff to the whole".
// Now and then a giant in a fight rears back (a short wind-up, the guardian's rear, `windupUntil`) and lets out a cry:
// every raider within its reach is heartened for a few seconds, its blows quicker, its pace faster and its bite a
// little harder. Giants are the brutes of the frost and the fire (giants all) and the frost's giant archers, and the
// giant bosses of those steps (the frost giant lord, the fire giant captain), whose cry carries over the whole field;
// Ymir's thought does not cry. A heavy blow on a giant as it rears (a crit, a club's crushing blow, Odin's thrust, or a blow worth a good
// share of its health) cuts the cry short. One heartening never stacks on another; cries of the brutes keep a gap
// between them wherever they are. Deterministic (`hash01` of the seed and the giant's id); kept in memory only, so a
// load forgets who is heartened and when each giant cries next.
import { CombatCue, MonsterRank } from './combat-events';
import { distance } from './geometry';
import { hash01 } from './numeric';
import { odinOf } from './odin-identity';
import type { Monster } from './person';
import { StrikeKind } from './strike-kind';
import { isBoss } from './boss-raids';
import { BossKind, bossKind } from './boss-patterns';
import { Family, familyOf, FoeBody, foeLook, stepsOn } from './campaign-steps';
import { creaturesNear } from './nearby-units';
import { experiment } from './experiments';
import type { TownState } from './town-state';

export const cryRules = {
  /** Seconds it rears back before the cry: a telegraph a heavy blow can break. */
  windup: 0.8,
  /** A brute's first cry comes this many seconds into its fight, then one every `pause` (each from the seed). */
  first: [3, 8] as const,
  pause: [14, 18] as const,
  /** After its cry was cut short it tries again this much later. */
  broken: 7,
  /** Seconds between any two brutes' cries anywhere, so a crowd of giants does not keep the whole horde heartened. */
  shared: 8,
  /** A brute is in a fight when it struck within this many seconds or one of Odin's stands this near. */
  fighting: 3,
  near: 5,
  /** Tiles its cry carries, and seconds it heartens. */
  reach: 9,
  seconds: 5,
  /** A giant boss's: over the whole field, longer, on its own clock. */
  boss: { reach: 60, seconds: 7, first: [6, 10] as const, pause: [20, 24] as const, near: 9 },
  /** While heartened: blows come this many times as often, it walks this much faster and bites this much harder. */
  quick: 1.3,
  pace: 1.2,
  bite: 1.15,
  /** A blow worth this share of a brute's health (a boss's `bossHeavy`) cuts its cry short. */
  heavy: 0.12,
  bossHeavy: 0.03,
} as const;

interface Crier {
  /** When it may cry next. */
  next: number;
  /** When its rear began, or -1. */
  rearing: number;
}
interface CryState {
  criers: WeakMap<Monster, Crier>;
  heartened: WeakMap<Monster, number>;
  /** When the last brute's cry was let out. */
  last: number;
  /** Cries let out, for the picture and the studies. */
  cries: number;
}
const states = new WeakMap<TownState, CryState>();
function stateOf(town: TownState): CryState {
  let s = states.get(town);
  if (!s) states.set(town, (s = { criers: new WeakMap(), heartened: new WeakMap(), last: -Infinity, cries: 0 }));
  return s;
}
const between = ([a, b]: readonly [number, number], u: number): number => a + (b - a) * u;

/** True for a giant that cries: a brute of the horde, a giant of the campaign's families, or a giant boss. */
export function isGiant(town: TownState, beast: Monster): boolean {
  if (!experiment('giantCry') || !beast.raider || beast.health <= 0) return false;
  // Ymir's thought does not cry (the user, 2026-12-03): only the giants of the frost and the fire.
  if (!stepsOn() || familyOf(town, beast) === Family.Thought) return false;
  if (isBoss(beast)) {
    const kind = bossKind(town, beast);
    return kind === BossKind.Lord || kind === BossKind.Captain;
  }
  return beast.rank === MonsterRank.Brute || (beast.rank === MonsterRank.Spitter && foeLook(town, beast).body === FoeBody.Giant);
}
/** True while a cry heartens `beast`. */
export function heartenedByCry(town: TownState, beast: Monster): boolean {
  return (states.get(town)?.heartened.get(beast) ?? -1) > town.time;
}
/** How many times as often its blows come, as fast it walks and as hard it bites while heartened (1 otherwise). */
export const cryQuick = (town: TownState, beast: Monster): number => heartenedByCry(town, beast) ? cryRules.quick : 1;
export const cryPace = (town: TownState, beast: Monster): number => heartenedByCry(town, beast) ? cryRules.pace : 1;
export const cryBite = (town: TownState, beast: Monster): number => heartenedByCry(town, beast) ? cryRules.bite : 1;
/** How many cries have been let out in this town since it was made or loaded. */
export const criesLetOut = (town: TownState): number => states.get(town)?.cries ?? 0;

/** The first time a cry rouses the horde in a run (kept in `town.told`). */
export const cryTold = 'giant-cry';
export const cryNotice = 'A giant\'s cry rouses the horde. Strike a giant hard as it rears to cut its cry short.';

/** A heavy blow landed on `beast` since `from`. */
function struckHard(town: TownState, beast: Monster, from: number, boss: boolean): boolean {
  const odin = odinOf(town)?.id ?? -2, heavy = (boss ? cryRules.bossHeavy : cryRules.heavy) * beast.vigor;
  for (const h of town.blows) {
    if (h.onPerson || h.creature !== beast.id || h.at < from || h.blocked) continue;
    if (h.crit || h.strike === StrikeKind.Crush || h.damage >= heavy || (!boss && h.attacker === odin)) return true;
  }
  return false;
}
/** In a fight: it struck a moment ago, or one of Odin's (or Odin himself, for a boss) stands near. */
function inFight(town: TownState, beast: Monster, boss: boolean): boolean {
  if (beast.swingAt >= 0 && town.time - beast.swingAt <= cryRules.fighting) return true;
  const odin = odinOf(town);
  if (odin && odin.health > 0 && distance(odin.position, beast.position) <= (boss ? cryRules.boss.near : cryRules.near)) return true;
  return false;
}
/** For the studies: `beast` rears for its cry on its next tick, whatever its clock and the brutes' gap. */
export function forceCry(town: TownState, beast: Monster): void {
  const s = stateOf(town);
  s.criers.set(beast, { next: town.time, rearing: -1 });
  s.last = -Infinity;
  beast.swingAt = town.time;
}
function breakCry(town: TownState, beast: Monster, crier: Crier): void {
  crier.rearing = -1;
  crier.next = town.time + cryRules.broken;
  beast.windupUntil = -1;
}
/** The horn can interrupt an actual war cry. Other prepared attacks keep their own timing. */
export function interruptCry(town: TownState, beast: Monster): boolean {
  const crier = states.get(town)?.criers.get(beast);
  if (!crier || crier.rearing < 0 || !isGiant(town, beast)) return false;
  breakCry(town, beast, crier);
  return true;
}
/** One tick of `beast`'s cry. True while it rears, so it neither walks nor strikes (nor, a boss, takes up a pattern). */
export function stepCry(town: TownState, beast: Monster): boolean {
  if (!isGiant(town, beast)) return false;
  const s = stateOf(town), boss = isBoss(beast), seed = town.world.seed();
  let c = s.criers.get(beast);
  if (!c) {
    // A brute loaded mid-rear has no cry to finish.
    if (!boss && beast.windupUntil >= 0) beast.windupUntil = -1;
    if (!inFight(town, beast, boss)) return false;
    s.criers.set(beast, (c = { next: town.time + between(boss ? cryRules.boss.first : cryRules.first, hash01(seed, beast.id, 0, 0xc71)), rearing: -1 }));
    return false;
  }
  if (c.rearing >= 0) {
    if (struckHard(town, beast, c.rearing, boss) || beast.health <= 0) {
      breakCry(town, beast, c);
      return false;
    }
    if (town.time < c.rearing + cryRules.windup) return true;
    c.rearing = -1;
    beast.windupUntil = -1;
    cry(town, s, beast, boss);
    c.next = town.time + between(boss ? cryRules.boss.pause : cryRules.pause, hash01(seed, beast.id, s.cries, 0xc72));
    return false;
  }
  if (town.time < c.next || beast.windupUntil >= 0 || (!boss && town.time - s.last < cryRules.shared)) return false;
  if (!inFight(town, beast, boss)) return false;
  c.rearing = town.time;
  // Brutes take their turn as one rears, so two never rear together.
  if (!boss) s.last = town.time + cryRules.windup;
  beast.windupUntil = town.time + cryRules.windup;
  beast.path = [];
  town.emit(CombatCue.Telegraph, beast.position, { creature: beast.id, radius: 0, duration: cryRules.windup, text: 'cry:rear' });
  return true;
}
function cry(town: TownState, s: CryState, beast: Monster, boss: boolean): void {
  const reach = boss ? cryRules.boss.reach : cryRules.reach,
    until = town.time + (boss ? cryRules.boss.seconds : cryRules.seconds);
  let roused = 0;
  const hearten = (m: Monster) => {
    if (!m.raider || m.health <= 0) return;
    if ((s.heartened.get(m) ?? -1) < until) s.heartened.set(m, until);
    ++roused;
  };
  if (boss) for (const m of town.beasts) { if (distance(m.position, beast.position) <= reach) hearten(m); }
  else for (const m of creaturesNear(town, beast.position, reach)) hearten(m);
  if (!boss) s.last = town.time;
  ++s.cries;
  town.emit(CombatCue.Telegraph, beast.position, {
    creature: beast.id, radius: 0, duration: 0, amount: roused, text: boss ? 'cry:boss' : 'cry',
  });
  if (!town.told.includes(cryTold)) {
    town.told.push(cryTold);
    town.notify(cryNotice);
  }
}
