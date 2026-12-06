// A giant's war cry. The user, 2026-12-03: "giant -> the giant's shout -> the giant's sound -> a buff to the whole".
// Now and then a giant in a fight rears back (a short wind-up, the guardian's rear, `windupUntil`) and lets out a cry:
// every raider within its reach is heartened for a few seconds, its blows quicker, its pace faster and its bite a
// little harder. Giants are the brutes of the frost and the fire (giants all) and the frost's giant archers, and the
// giant bosses of those steps (the frost giant lord, the fire giant captain), whose cry carries over the whole field;
// Ymir's thought does not cry. A heavy blow on a giant as it rears (a crit, a club's crushing blow, Odin's thrust, or a blow worth a good
// share of its health) cuts the cry short. One heartening never stacks on another; cries of the brutes keep a gap
// between them wherever they are. Deterministic (`hash01` of the seed and the giant's id); kept in memory only, so a
// load forgets who is heartened and when each giant cries next.
import { CombatCue } from './combat-events';
import { distance, type Point } from './geometry';
import { hash01 } from './numeric';
import { odinOf } from './odin-identity';
import type { Monster, Person } from './person';
import { pushAway } from './combat-shove';
import { cutSwing } from './swing';
import { belongsToFaction } from './faction';
import { StrikeKind } from './strike-kind';
import { isBoss } from './boss-raids';
import { BossKind, bossKind } from './boss-patterns';
import { Family, familyOf, stepsOn } from './campaign-steps';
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
  /** A boss's retry after its cry was cut short. */
  bossBroken: 3,
  /** Seconds between any two brutes' cries anywhere, so a crowd of giants does not keep the whole horde heartened. */
  shared: 8,
  /** A brute is in a fight when it struck within this many seconds or one of Odin's stands this near. */
  fighting: 3,
  near: 5,
  /** Tiles its cry carries, and seconds it heartens. */
  reach: 9,
  seconds: 5,
  /** A giant boss's: over the whole field, longer, on its own clock. */
  boss: { reach: 60, seconds: 7, first: [1.5, 3] as const, pause: [16, 20] as const, near: 9 },
  /** Seconds it holds the roar after the rear (the cry lasts the rear and this), standing still. */
  hold: 0.45,
  /** The cry's wave (the user, 2026-12-06: "a wave ... and the cry knocks allies back"): it runs out over the ground at
   * `speed` tiles a second to `radius`, throwing everyone of Odin's it reaches `push[0]` tiles at the centre down to
   * `push[1]` at the rim, away from the giant. No damage. */
  wave: { speed: 14, radius: 6, push: [1.2, 0.4] as const },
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
  /** When its last cry was let out, while its wave still runs, and who that wave has thrown. */
  cried?: number;
  thrown?: Set<Person>;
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

/** True for a giant that cries: a giant boss (the frost giant lord, the fire giant captain); the horde's giants never do. */
export function isGiant(town: TownState, beast: Monster): boolean {
  if (!experiment('giantCry') || !beast.raider || beast.health <= 0) return false;
  // Ymir's thought does not cry (the user, 2026-12-03): only the giants of the frost and the fire.
  if (!stepsOn() || familyOf(town, beast) === Family.Thought) return false;
  if (isBoss(beast)) {
    const kind = bossKind(town, beast);
    return kind === BossKind.Lord || kind === BossKind.Captain;
  }
  // Only the giant bosses cry (the user, 2026-12-04: "the cry is for the boss class only").
  return false;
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
    // A boss's cry is cut only by a crit or a blow worth a share of its health: a club's crush lands every second in a
    // band with breakers and cut nearly every rear.
    if (h.crit || (!boss && h.strike === StrikeKind.Crush) || h.damage >= heavy || (!boss && h.attacker === odin)) return true;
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
  crier.cried = crier.thrown = undefined;
  crier.next = town.time + (isBoss(beast) ? cryRules.bossBroken : cryRules.broken);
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
  if (c.cried !== undefined) {
    const held = town.time < c.cried + cryRules.hold;
    if (!runWave(town, beast, c) && !held) c.cried = c.thrown = undefined;
    if (held && beast.health > 0) return true;
    if (beast.windupUntil >= 0 && beast.windupUntil <= town.time + 1e-9 && c.rearing < 0) beast.windupUntil = -1;
  }
  if (c.rearing >= 0) {
    if (struckHard(town, beast, c.rearing, boss) || beast.health <= 0) {
      breakCry(town, beast, c);
      return false;
    }
    if (town.time < c.rearing + cryRules.windup) return true;
    c.rearing = -1;
    beast.windupUntil = town.time + cryRules.hold;
    c.cried = town.time;
    c.thrown = new Set();
    cry(town, s, beast, boss);
    runWave(town, beast, c);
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
/** Who of Odin's each cry's wave threw, and when and from where, for the picture's flinch; kept in memory only. */
const flinches = new WeakMap<object, Map<number, { at: number; from: Point; to: Point }>>();
export const cryFlinches = (town: object): ReadonlyMap<number, { at: number; from: Point; to: Point }> => flinches.get(town) ?? new Map();
/** The wave of `crier`'s cry throws whoever of Odin's its front has reached; false once it has run its course. */
function runWave(town: TownState, beast: Monster, c: Crier): boolean {
  const { speed, radius, push } = cryRules.wave, front = Math.min(radius, (town.time - c.cried!) * speed);
  for (const p of town.folk) {
    if (c.thrown!.has(p) || p.inside || p.health <= 0 || p.downedAt >= 0 || !belongsToFaction(p)) continue;
    const d = distance(p.position, beast.position);
    if (d > front) continue;
    c.thrown!.add(p);
    let flinch = flinches.get(town);
    if (!flinch) flinches.set(town, (flinch = new Map()));
    for (const [id, f] of flinch) if (town.time - f.at > 1) flinch.delete(id);
    flinch.set(p.id, { at: town.time, from: { ...beast.position }, to: { ...p.position } });
    cutSwing(town, p);
    pushAway(town, p, beast.position, push[0] + (push[1] - push[0]) * Math.min(1, d / radius));
  }
  return front < radius;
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
