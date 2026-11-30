// Odin's automatic skills, an experiment behind the switch `odinSkills` (`experiments.ts`). The user, 2026-12-01:
// "diversifying Odin's skills" and "Make Odin's skills automatic too." No keys, no aiming, no buttons: each skill is
// gained and raised as a level card (`odin-skill-rows.ts`, read by `odin-perks.ts`) and casts by itself from where
// Odin stands, on its own cooldown, when there is something for it. Each wants Odin in another place: Gungnir thrown at
// the front facing a line of enemies, Grasping roots in the thick of them, War cry among his fighters, Mending pulse
// among the wounded. They cost time only: mana stays Give life's. Gungnir is one throw that does not come back (the
// user, 2026-12-01: "really it should throw only one ... the throwing and then coming back is a bit not good either").
// Deterministic (no roll at all) and transient: cooldowns and casts are not saved.
import { MonsterRank } from './combat-events';
import { experiment } from './experiments';
import { distance, type Point } from './geometry';
import { creaturesNear } from './nearby-units';
import { f32 as f } from './numeric';
import { odinOf } from './odin-identity';
import { hasten, holdFast } from './odin-skill-rows';
import { perkCount } from './odin-perks';
import type { Monster, Person } from './person';
import { isSprout } from './sprouts';
import { StrikeKind } from './strike-kind';
import type { CombatTown } from './town-monsters';

export const skillRules = {
  /** Gungnir thrown, one spear: the wind-up before it leaves his hand, its pace in tiles a second, how wide its line,
   * and by level (first, then each level more): seconds between throws, how far it flies, its hurt against his own blow
   * and how many enemies it runs through. */
  spear: { windup: 0.22, pace: 24, width: 0.6, every: 4, everyGrow: -0.25, reach: 6, reachGrow: 0.75, power: 1.2, powerGrow: 0.3, pierce: 3, pierceGrow: 1 },
  /** Grasping roots: seconds between bursts, how many enemies must crowd him, the round's radius and its growth a level,
   * how long they hold and its growth a level, and the hurt against his own blow. */
  roots: { every: 7, crowd: 3, radius: 2.2, radiusGrow: 0.35, hold: 1.4, holdGrow: 0.3, power: 0.5 },
  /** War cry: seconds between cries, its reach and growth a level, how long the children strike faster and its growth,
   * and how many of them must be near an enemy for it to be worth crying. */
  call: { every: 10, reach: 6, reachGrow: 0.75, lasts: 4, lastsGrow: 1, fighters: 3 },
  /** Mending pulse: seconds between pulses, its reach and growth, the share of health it gives a child and its growth,
   * and Odin's share. */
  mend: { every: 8, reach: 5, reachGrow: 0.5, share: 0.3, shareGrow: 0.1, odin: 0.15 },
};
export type SkillId = 'spear' | 'roots' | 'call' | 'mend';
export const skillIds: readonly SkillId[] = ['spear', 'roots', 'call', 'mend'];
/** A skill's level: how many times its card was chosen (a rare card counts twice). */
export const skillLevel = (town: CombatTown, id: SkillId): number => (experiment('odinSkills') ? perkCount(town, 'odinskill:' + id) : 0);
/** Gungnir's numbers at `level`. */
export function spearAt(level: number): { every: number; reach: number; power: number; pierce: number } {
  const r = skillRules.spear, n = Math.max(0, level - 1);
  return { every: r.every + r.everyGrow * n, reach: r.reach + r.reachGrow * n, power: r.power + r.powerGrow * n, pierce: r.pierce + r.pierceGrow * n };
}
/** Seconds between casts of `id` at `level`. */
const everyOf = (id: SkillId, level: number): number => (id === 'spear' ? spearAt(level).every : skillRules[id].every);

/** One cast, for the picture and the sound: who and where it touched. */
export interface SkillCast {
  serial: number;
  skill: SkillId;
  at: number;
  from: Point;
  level: number;
  /** The round's radius; Gungnir's flight in tiles. */
  radius: number;
  /** Gungnir: where its flight ends, when it leaves his hand and how long it flies. */
  to?: Point;
  release?: number;
  flight?: number;
  /** Where each enemy struck or each child touched stood. */
  touched: Point[];
}
interface SkillState {
  ready: Map<SkillId, number>;
  casts: SkillCast[];
  next: number;
  /** Gungnir's hits still to land, each as the spear passes its enemy. */
  pierces: { at: number; creature: number; damage: number }[];
}
const states = new WeakMap<CombatTown, SkillState>();
function stateOf(town: CombatTown): SkillState {
  let state = states.get(town);
  if (!state) states.set(town, (state = { ready: new Map(), casts: [], next: 0, pierces: [] }));
  return state;
}
/** The casts of the last few seconds, oldest first. */
export const skillCasts = (town: CombatTown): readonly SkillCast[] => states.get(town)?.casts ?? [];
/** Seconds until each skill Odin has can cast again, for a row of pips. */
export function skillCooldowns(town: CombatTown): { id: SkillId; left: number; every: number }[] {
  const state = states.get(town);
  return skillIds.filter((id) => skillLevel(town, id) > 0)
    .map((id) => ({ id, left: Math.max(0, (state?.ready.get(id) ?? town.time) - town.time), every: everyOf(id, skillLevel(town, id)) }));
}
const foe = (m: Monster): boolean => m.health > 0 && !m.insideLair && m.animal === null && (m.raider || m.angry);
function record(town: CombatTown, state: SkillState, cast: Omit<SkillCast, 'serial' | 'at'>): void {
  state.casts.push({ ...cast, serial: state.next++, at: town.time });
  while (state.casts.length && town.time - state.casts[0].at > 3) state.casts.shift();
}
/** A skill's hit on one enemy: it is struck as by Odin, seen and counted as his blow. */
function hit(town: CombatTown, odin: Person, m: Monster, damage: number, kind: StrikeKind): void {
  const at = { ...m.position };
  town.hurtCreature(m, damage, odin);
  town.blows.push({
    serial: town.nextBlow++, from: { ...odin.position }, to: at, creature: m.id, damage: Math.round(f(damage * 10)),
    onPerson: false, ranged: true, at: town.time, person: odin.id, attacker: odin.id, strike: kind, primary: false,
  });
}
/** Gungnir thrown: one spear at the nearest enemy, through the line beyond it. Who it runs through is chosen as it
 * leaves his hand after the wind-up; each is struck when the spear passes it. It does not come back. */
function throwSpear(town: CombatTown, odin: Person, state: SkillState, level: number): boolean {
  const rules = skillRules.spear, at = spearAt(level),
    near = creaturesNear(town, odin.position, at.reach, true).filter(foe);
  if (!near.length) return false;
  const from = { ...odin.position }, aim = Math.atan2(near[0].position.y - from.y, near[0].position.x - from.x),
    dx = Math.cos(aim), dy = Math.sin(aim), to = { x: from.x + dx * at.reach, y: from.y + dy * at.reach },
    release = town.time + rules.windup, flight = at.reach / rules.pace, blow = town.blowStrength(odin);
  const struck: { along: number; m: Monster }[] = [];
  for (const m of creaturesNear(town, from, at.reach + 1)) {
    if (!foe(m)) continue;
    const ox = m.position.x - from.x, oy = m.position.y - from.y, along = ox * dx + oy * dy;
    if (along >= 0 && along <= at.reach && Math.abs(ox * dy - oy * dx) <= rules.width) struck.push({ along, m });
  }
  struck.sort((a, b) => a.along - b.along);
  for (const { along, m } of struck.slice(0, at.pierce))
    state.pierces.push({ at: release + (along / at.reach) * flight, creature: m.id, damage: f(blow * at.power) });
  record(town, state, { skill: 'spear', from, level, radius: at.reach, touched: [], to, release, flight });
  return true;
}
/** The spear's hits whose time has come. */
function landPierces(town: CombatTown, odin: Person, state: SkillState): void {
  if (!state.pierces.length) return;
  const due = state.pierces.filter((p) => p.at <= town.time);
  if (!due.length) return;
  state.pierces = state.pierces.filter((p) => p.at > town.time);
  for (const p of due) {
    const m = town.beasts.find((b) => b.id === p.creature);
    if (m && foe(m)) hit(town, odin, m, p.damage, StrikeKind.Pierce);
  }
}
function burstRoots(town: CombatTown, odin: Person, state: SkillState, level: number): boolean {
  const rules = skillRules.roots, radius = rules.radius + rules.radiusGrow * (level - 1),
    inside = creaturesNear(town, odin.position, radius).filter(foe);
  if (inside.length < rules.crowd) return false;
  const blow = town.blowStrength(odin), until = town.time + rules.hold + rules.holdGrow * (level - 1), touched: Point[] = [];
  for (const m of inside) {
    touched.push({ ...m.position });
    // A boss is hurt but not held: its own pattern goes on.
    if (m.rank !== MonsterRank.Guardian) holdFast(m, until);
    hit(town, odin, m, f(blow * rules.power), StrikeKind.Crush);
  }
  record(town, state, { skill: 'roots', from: { ...odin.position }, level, radius, touched });
  return true;
}
function warCry(town: CombatTown, odin: Person, state: SkillState, level: number): boolean {
  const rules = skillRules.call, reach = rules.reach + rules.reachGrow * (level - 1),
    near = town.folk.filter((p) => isSprout(p) && p.health > 0 && !p.inside && distance(p.position, odin.position) <= reach),
    fighting = near.filter((p) => creaturesNear(town, p.position, 2.5).some(foe));
  if (fighting.length < rules.fighters) return false;
  const until = town.time + rules.lasts + rules.lastsGrow * (level - 1);
  for (const p of near) hasten(p, until);
  record(town, state, { skill: 'call', from: { ...odin.position }, level, radius: reach, touched: near.map((p) => ({ ...p.position })) });
  return true;
}
function mendPulse(town: CombatTown, odin: Person, state: SkillState, level: number): boolean {
  const rules = skillRules.mend, reach = rules.reach + rules.reachGrow * (level - 1),
    hurt = town.folk.filter((p) => isSprout(p) && p.health > 0 && p.health < 0.8 && !p.inside && distance(p.position, odin.position) <= reach);
  if (!hurt.length && odin.health >= 0.9) return false;
  const share = rules.share + rules.shareGrow * (level - 1);
  for (const p of hurt) p.health = Math.min(1, f(p.health + share));
  odin.health = Math.min(1, f(odin.health + rules.odin));
  record(town, state, { skill: 'mend', from: { ...odin.position }, level, radius: reach, touched: hurt.map((p) => ({ ...p.position })) });
  return true;
}
const casters: Record<SkillId, (town: CombatTown, odin: Person, state: SkillState, level: number) => boolean> = {
  spear: throwSpear,
  roots: burstRoots,
  call: warCry,
  mend: mendPulse,
};
/** Each tick: every skill Odin has casts when it is ready and there is something for it. */
export function castOdinSkills(town: CombatTown): void {
  if (!experiment('odinSkills')) return;
  const odin = odinOf(town);
  if (!odin || odin.health <= 0 || odin.downedAt >= 0 || odin.inside) return;
  const state = stateOf(town);
  landPierces(town, odin, state);
  for (const id of skillIds) {
    const level = skillLevel(town, id);
    if (!level || town.time < (state.ready.get(id) ?? 0)) continue;
    if (casters[id](town, odin, state, level)) state.ready.set(id, town.time + everyOf(id, level));
    // Nothing for it now: it looks again in a moment rather than every tick.
    else state.ready.set(id, town.time + 0.25);
  }
}
