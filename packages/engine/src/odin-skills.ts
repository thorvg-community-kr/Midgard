// Odin's automatic skills, an experiment behind the switch `odinSkills` (`experiments.ts`). The user, 2026-12-01:
// "diversifying Odin's skills" and "Make Odin's skills automatic too." No keys, no aiming, no buttons: each skill is
// gained and raised as a level card (`odin-skill-rows.ts`, read by `odin-perks.ts`) and casts by itself from where
// Odin stands, on its own cooldown, when there is something for it. Each wants Odin in another place: Gungnir thrown at
// the front facing a line of enemies, Grasping roots in the thick of them, War cry among his fighters, Mending pulse
// among the wounded. They cost time only: mana stays Give life's. Gungnir is one throw that does not come back (the
// user, 2026-12-01: "really it should throw only one ... the throwing and then coming back is a bit not good either").
// Two more came on 2026-12-02 (the user: "also add chain lightning: when he attacks with the spear (it is an option
// that strengthens the normal attack), it chains to 2, 4, 8 enemies, like that, with splash damage" and "Summon ravens
// → ravens around [Odin] → the ravens perform a ranged attack flinging feathers (1, 2, 3, 4 ravens)"): Chain lightning
// is no cast but leaps on from each of his own spear blows (`chainFromBlow`, called on the blow's contact), and the
// ravens, once taken, are always about him and each flings its feathers on its own cooldown (`flingFeathers`).
// The first spear (the user, 2026-12-02: "add the spear throw at the start of battle (a one-time) skill, and add its
// presentation"): with the days of the rounds, once a day as its battle opens, Odin hurls Gungnir high over the field
// into the thick of the first groups (`hurlFirstSpear`), as in the myth he opens a battle by throwing his spear over the
// enemy host.
// Geri and Freki and the Valkyrie (the user, 2026-12-02: "Add the two wolves. Add the Valkyrie → when [a unit] dies, it is
// revived once."): two wolves fight beside him (`runWolves`), and a tree child struck down is caught and set down alive
// again once (`valkyrieCatches`, called by `strikeDown`).
// Deterministic (no roll at all) and transient: cooldowns and casts are not saved.
import { MonsterRank } from './combat-events';
import { experiment } from './experiments';
import { distance, type Point } from './geometry';
import { pushAway } from './combat-shove';
import { creaturesNear } from './nearby-units';
import { bounded, inPlay, playArea } from './play-area';
import { nearestCampfire } from './campfire';
import { ownHome } from './own-home';
import { siegeRaids } from './raid-progression';
import { lairBreed } from './town-monsters';
import { roundOutlook } from './raid-rounds';
import { f32 as f } from './numeric';
import { odinOf } from './odin-identity';
import { hasten, holdFast } from './odin-skill-rows';
import { perkCount, retiredSkills } from './odin-perks';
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
  /** Chain lightning: enemies it leaps to at each level, the longest leap in tiles, the share of his blow the first leap
   * deals and what each further leap keeps of the one before. */
  chain: { leaps: [2, 4, 8] as readonly number[], hop: 2.5, first: 0.6, falloff: 0.85 },
  /** Ravens: always two, Huginn and Muninn (the user, 2026-12-02: "not by number; two from the start, and upgrades in
   * the direction of how fast they fling feathers, or more feathers flung"); by level (1 to 5) seconds between one
   * raven's flings and feathers a fling (1.6 s and one, 1.3 s and one, 1.3 s and two, 1.0 s and two, 1.0 s and three);
   * how far from them a feather reaches, a feather's hurt against his own blow, its pace in tiles a second, and the
   * ravens' ring about Odin (tiles), height (pixels) and turn (radians a second). */
  ravens: { count: 2, every: [1.6, 1.3, 1.3, 1, 1] as readonly number[], feathers: [1, 1, 2, 2, 3] as readonly number[],
    reach: 5.5, power: 0.45, pace: 12, ring: 1.1, height: 30, turn: 1.1 },
  /** The first spear: how near the first raiders must come (tiles) and how many, the longest it waits after the day
   * begins (seconds) before it is thrown at the way in anyway, its wind-up and high flight, and by level (first,
   * second, third) the round it strikes (tiles), its hurt against his own blow, and how long the struck lie knocked
   * down (seconds); the struck are thrown this far from its middle (tiles). */
  /** Geri and Freki: their pace (tiles a second), how far from Odin they take up a foe, how far they bite, the seconds
   * between bites, the arc of a bite (radians) and how many it takes, and by level (first, then each level more) a bite's
   * hurt against his own blow, their health (a tree child's is 1) and the seconds before a fallen wolf is back. */
  wolves: { pace: 2.4, notice: 4.5, bite: 1, every: 0.9, arc: (2 * Math.PI) / 3, most: 3, power: 0.5, powerGrow: 0.15,
    health: 3, healthGrow: 0.75, back: 20, backGrow: -2.5, side: 0.9 },
  /** The Valkyrie: tree children caught a day by level, the seconds until one caught is set down alive, and the share of
   * its health it comes back with. */
  valkyrie: { catches: [1, 2, 3] as readonly number[], back: [5, 4, 3] as readonly number[], health: 0.5 },
  first: { reach: 14, crowd: 3, wait: 12, windup: 0.35, flight: 1.1, radius: [2.5, 3.2, 4] as readonly number[],
    power: [3, 4.5, 6] as readonly number[], down: [1, 1.3, 1.6] as readonly number[], throw: 0.8 },
};
export type SkillId = 'spear' | 'roots' | 'call' | 'mend' | 'chain' | 'ravens' | 'first' | 'wolves' | 'valkyrie';
/** The skills cast on a cooldown of their own; chain lightning rides his blows and the ravens fling on their own. */
type CastId = 'spear' | 'roots' | 'call' | 'mend';
export const skillIds: readonly CastId[] = ['spear', 'roots', 'call', 'mend'];
/** A skill's level: how many times its card was chosen (a rare card counts twice). */
export const skillLevel = (town: CombatTown, id: SkillId): number =>
  experiment('odinSkills') && !retiredSkills.includes('odinskill:' + id) ? perkCount(town, 'odinskill:' + id) : 0;
/** Gungnir's numbers at `level`. */
export function spearAt(level: number): { every: number; reach: number; power: number; pierce: number } {
  const r = skillRules.spear, n = Math.max(0, level - 1);
  return { every: r.every + r.everyGrow * n, reach: r.reach + r.reachGrow * n, power: r.power + r.powerGrow * n, pierce: r.pierce + r.pierceGrow * n };
}
/** Seconds between casts of `id` at `level`. */
const everyOf = (id: CastId, level: number): number => (id === 'spear' ? spearAt(level).every : skillRules[id].every);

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
  /** Where each enemy struck or each child touched stood; chain lightning: where it leapt from first, then each in turn. */
  touched: Point[];
  /** A raven's feather: which raven of the ring flung it. */
  raven?: number;
}
interface SkillState {
  ready: Map<CastId, number>;
  casts: SkillCast[];
  next: number;
  /** Gungnir's hits still to land, each as the spear passes its enemy. */
  pierces: { at: number; creature: number; damage: number }[];
  /** When each raven may next fling a feather, and the feathers in flight (a hit as each lands). */
  ravens: number[];
  feathers: { at: number; creature: number; damage: number }[];
  /** The day whose first spear has been thrown, and the landing still to come. */
  firstDay: number;
  landing: { at: number; center: Point; radius: number; damage: number; down: number } | null;
  wolves: Wolf[];
  /** Tree children the Valkyrie holds, to be set down alive, and how many she caught on which day. */
  caught: { id: number; at: number }[];
  catchDay: number;
  catches: number;
}
/** One of Odin's wolves: where it is, its health (1 is whole), when it is back if fallen, its next bite, its foe. */
export interface Wolf {
  position: Point;
  health: number;
  down: number;
  ready: number;
  biteAt: number;
  foe: number;
  facing: number;
}
const states = new WeakMap<CombatTown, SkillState>();
function stateOf(town: CombatTown): SkillState {
  let state = states.get(town);
  if (!state) states.set(town, (state = { ready: new Map(), casts: [], next: 0, pierces: [], ravens: [], feathers: [], firstDay: -1, landing: null, wolves: [], caught: [], catchDay: -1, catches: 0 }));
  return state;
}
/** The casts of the last few seconds, oldest first. */
export const skillCasts = (town: CombatTown): readonly SkillCast[] => states.get(town)?.casts ?? [];
/** Seconds until each skill Odin has can cast again, for a row of pips. */
export function skillCooldowns(town: CombatTown): { id: CastId; left: number; every: number }[] {
  const state = states.get(town);
  return skillIds.filter((id) => skillLevel(town, id) > 0)
    .map((id) => ({ id, left: Math.max(0, (state?.ready.get(id) ?? town.time) - town.time), every: everyOf(id, skillLevel(town, id)) }));
}
const foe = (m: Monster): boolean => m.health > 0 && m.animal === null && (m.raider || m.angry);
function record(town: CombatTown, state: SkillState, cast: Omit<SkillCast, 'serial' | 'at'>): void {
  state.casts.push({ ...cast, serial: state.next++, at: town.time });
  while (state.casts.length && town.time - state.casts[0].at > 3) state.casts.shift();
}
/** A skill's hit on one enemy: it is struck as by Odin, seen and counted as his blow. */
function hit(town: CombatTown, odin: Person, m: Monster, damage: number, kind: StrikeKind, from: Point = odin.position): void {
  const at = { ...m.position };
  town.hurtCreature(m, damage, odin);
  town.blows.push({
    serial: town.nextBlow++, from: { ...from }, to: at, creature: m.id, damage: Math.round(f(damage * 10)),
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
/** Chain lightning's numbers at `level` (1 to 3): how many it leaps to, and the share of his blow on each in turn. */
export function chainAt(level: number): { leaps: number; shares: number[] } {
  const r = skillRules.chain, leaps = r.leaps[Math.min(r.leaps.length, Math.max(1, level)) - 1];
  return { leaps, shares: Array.from({ length: leaps }, (_, i) => r.first * Math.pow(r.falloff, i)) };
}
/**
 * Chain lightning, on the contact of Odin's own spear blow: from the enemy the blow landed on it leaps to the nearest
 * enemy not yet struck by this blow within a hop, then on from that one, as many times as its level gives, each one it
 * reaches struck by its share of the blow. `struck` are the enemies the blow itself took (its area), never leapt to.
 */
export function chainFromBlow(town: CombatTown, odin: Person, first: Monster, struck: readonly Monster[]): void {
  const level = skillLevel(town, 'chain');
  if (!level) return;
  const { leaps, shares } = chainAt(level), hop = skillRules.chain.hop, blow = town.blowStrength(odin),
    taken = new Set(struck.map((m) => m.id)), path: Point[] = [{ ...first.position }];
  taken.add(first.id);
  let from = first.position;
  for (let i = 0; i < leaps; ++i) {
    let next: Monster | null = null, gap = Infinity;
    for (const m of creaturesNear(town, from, hop)) {
      if (!foe(m) || taken.has(m.id)) continue;
      const d = distance(m.position, from);
      if (d <= hop && (d < gap || (d === gap && next && m.id < next.id))) [next, gap] = [m, d];
    }
    if (!next) break;
    taken.add(next.id);
    path.push({ ...next.position });
    hit(town, odin, next, f(blow * shares[i]), StrikeKind.Chain, from);
    from = next.position;
  }
  if (path.length > 1) record(town, stateOf(town), { skill: 'chain', from: { ...odin.position }, level, radius: hop, touched: path });
}
/** Where raven `i` of `n` flies about Odin at `now`: on its ring, turning, a little apart from the others. */
export function ravenSpot(odin: Point, i: number, n: number, now: number): Point {
  const r = skillRules.ravens, a = now * r.turn + (i * Math.PI * 2) / Math.max(1, n);
  return { x: odin.x + Math.cos(a) * r.ring, y: odin.y + Math.sin(a) * r.ring };
}
/** The ravens about Odin: two once taken, each flinging its feathers on its own cooldown at enemies within reach, each
 * feather at the one fewest other feathers fly at among the nearest (as the archers spread their shots), the nearest on
 * a tie. */
function flingFeathers(town: CombatTown, odin: Person, state: SkillState): void {
  const level = Math.min(5, skillLevel(town, 'ravens')), n = level ? skillRules.ravens.count : 0;
  if (state.feathers.length) {
    const due = state.feathers.filter((p) => p.at <= town.time);
    if (due.length) {
      state.feathers = state.feathers.filter((p) => p.at > town.time);
      for (const p of due) {
        const m = town.beasts.find((b) => b.id === p.creature);
        if (m && foe(m)) hit(town, odin, m, p.damage, StrikeKind.Single);
      }
    }
  }
  if (!n) return;
  const r = skillRules.ravens, every = r.every[level - 1], feathers = r.feathers[level - 1];
  while (state.ravens.length < n) state.ravens.push(town.time + (every * state.ravens.length) / n);
  for (let i = 0; i < n; ++i) {
    if (town.time < state.ravens[i]) continue;
    const from = ravenSpot(odin.position, i, n, town.time),
      near = creaturesNear(town, from, r.reach, true).filter(foe).slice(0, 8);
    if (!near.length) {
      state.ravens[i] = town.time + 0.25;
      continue;
    }
    const aimed = (m: Monster) => state.feathers.reduce((k, p) => k + Number(p.creature === m.id), 0);
    for (let j = 0; j < feathers; ++j) {
      let target = near[0], least = aimed(target);
      for (const m of near) {
        const k = aimed(m);
        if (k < least) [target, least] = [m, k];
      }
      const flight = distance(from, target.position) / r.pace;
      state.feathers.push({ at: town.time + flight, creature: target.id, damage: f(town.blowStrength(odin) * r.power) });
      record(town, state, { skill: 'ravens', from, level, radius: r.reach, touched: [], to: { ...target.position }, release: town.time, flight, raven: i });
    }
    state.ravens[i] = town.time + every;
  }
}
/**
 * The first spear: once a day of the rounds, as soon as at least `crowd` raiders have come within `reach` of Odin (or
 * at the way in after `wait` seconds if none has), he winds up and hurls Gungnir high into the thickest of them: the
 * raider with the most others within its round. It lands a flight later and strikes everything in the round, throwing
 * them back and knocking them down. His own spear is in his hand again when the flight is over.
 */
function hurlFirstSpear(town: CombatTown, odin: Person, state: SkillState): void {
  if (state.landing && town.time >= state.landing.at) {
    const { center, radius, damage, down } = state.landing;
    state.landing = null;
    for (const m of creaturesNear(town, center, radius)) {
      if (!foe(m) || distance(m.position, center) > radius) continue;
      hit(town, odin, m, damage, StrikeKind.Crush);
      if (m.health > 0 && m.rank !== MonsterRank.Guardian) {
        m.ready = Math.max(m.ready, town.time + down);
        holdFast(m, town.time + down);
        pushAway(town, m, center, skillRules.first.throw);
      }
    }
  }
  const level = Math.min(3, skillLevel(town, 'first'));
  if (!level) return;
  const day = roundOutlook(town);
  if (!day || day.phase !== 'round' || state.firstDay === day.round) return;
  const r = skillRules.first, radius = r.radius[level - 1],
    near = creaturesNear(town, odin.position, r.reach).filter((m) => foe(m) && m.raider);
  let to: Point | null = null;
  if (near.length >= r.crowd) {
    let best = near[0], most = -1;
    for (const m of near) {
      let k = 0;
      for (const o of near) if (distance(o.position, m.position) <= radius) ++k;
      if (k > most || (k === most && m.id < best.id)) [best, most] = [m, k];
    }
    to = { ...best.position };
  } else if (day.since >= r.wait) {
    const area = playArea(town.world), way = area.entries[area.way];
    if (way) to = { ...way.gate };
  }
  if (!to) return;
  state.firstDay = day.round;
  const release = town.time + r.windup;
  state.landing = { at: release + r.flight, center: to, radius, damage: f(town.blowStrength(odin) * r.power[level - 1]), down: r.down[level - 1] };
  record(town, state, { skill: 'first', from: { ...odin.position }, level, radius, touched: [], to, release, flight: r.flight });
}
/** Odin's wolves as they are now, for the picture. */
export const wolvesOf = (town: CombatTown): readonly Wolf[] => states.get(town)?.wolves ?? [];
/** A wolf's numbers at `level`. */
export function wolfAt(level: number): { power: number; health: number; back: number } {
  const r = skillRules.wolves, n = Math.max(0, level - 1);
  return { power: r.power + r.powerGrow * n, health: r.health + r.healthGrow * n, back: r.back + r.backGrow * n };
}
/**
 * Geri and Freki: two wolves at Odin's sides, each taking up the nearest foe within `notice` of him, running to it and
 * biting every `every` seconds: a blade's arc in front of it, up to `most` enemies, each a share of his blow. Enemies
 * standing at a wolf wear it down by their own bites a second; fallen, it is back at his side `back` seconds later,
 * whole. They never leave the play area.
 */
function runWolves(town: CombatTown, odin: Person, state: SkillState, dt: number): void {
  const level = Math.min(5, skillLevel(town, 'wolves'));
  if (!level) {
    state.wolves = [];
    return;
  }
  const r = skillRules.wolves, at = wolfAt(level);
  while (state.wolves.length < 2) {
    const side = state.wolves.length ? -1 : 1;
    state.wolves.push({ position: town.grid.nearestWalkable({ x: odin.position.x + side * r.side, y: odin.position.y + side * r.side }),
      health: 1, down: -1, ready: town.time, biteAt: -1, foe: -1, facing: side });
  }
  state.wolves.forEach((wolf, i) => {
    const side = i ? -1 : 1;
    if (wolf.down >= 0) {
      if (town.time < wolf.down) return;
      wolf.down = -1;
      wolf.health = 1;
      wolf.position = town.grid.nearestWalkable({ x: odin.position.x + side * r.side, y: odin.position.y + side * r.side });
    }
    // The foe: the one it is on while it stays near Odin, else the nearest within his notice.
    let foeOf = wolf.foe >= 0 ? town.beasts.find((m) => m.id === wolf.foe) : undefined;
    if (!foeOf || !foe(foeOf) || distance(foeOf.position, odin.position) > r.notice + 1) {
      foeOf = creaturesNear(town, odin.position, r.notice, true).find(foe);
      wolf.foe = foeOf?.id ?? -1;
    }
    const goal = foeOf ? foeOf.position : { x: odin.position.x + side * r.side, y: odin.position.y + side * r.side * 0.5 },
      gap = distance(wolf.position, goal), stop = foeOf ? r.bite * 0.7 : 0.15;
    if (gap > stop) {
      const step = Math.min(gap - stop, r.pace * dt),
        next = { x: wolf.position.x + ((goal.x - wolf.position.x) / gap) * step, y: wolf.position.y + ((goal.y - wolf.position.y) / gap) * step };
      if (town.grid.walkable(next) && (!bounded(town) || inPlay(town.world, next))) wolf.position = next;
      if (Math.abs(goal.x - goal.y - (wolf.position.x - wolf.position.y)) > 0.05) wolf.facing = goal.x - goal.y > wolf.position.x - wolf.position.y ? 1 : -1;
    }
    if (foeOf && gap <= r.bite && town.time >= wolf.ready) {
      const aim = Math.atan2(foeOf.position.y - wolf.position.y, foeOf.position.x - wolf.position.x),
        damage = f(town.blowStrength(odin) * at.power), struck: Monster[] = [foeOf];
      for (const m of creaturesNear(town, wolf.position, r.bite + 0.3, true)) {
        if (struck.length >= r.most) break;
        if (m === foeOf || !foe(m)) continue;
        const a = Math.atan2(m.position.y - wolf.position.y, m.position.x - wolf.position.x), turn = Math.abs(Math.atan2(Math.sin(a - aim), Math.cos(a - aim)));
        if (turn <= r.arc / 2) struck.push(m);
      }
      for (const m of struck) hit(town, odin, m, damage, StrikeKind.Cleave, wolf.position);
      wolf.ready = town.time + r.every;
      wolf.biteAt = town.time;
    }
    // What stands at it bites it, each by its own bite a second.
    let hurt = 0;
    for (const m of creaturesNear(town, wolf.position, 0.8))
      if (foe(m)) {
        const breed = lairBreed(town.world, m);
        hurt += (breed.bite * m.strength * (m.raider ? siegeRaids.raiderBite : 1)) / Math.max(0.3, breed.pause);
      }
    wolf.health = f(wolf.health - (hurt * dt) / at.health);
    if (wolf.health <= 0) {
      wolf.down = town.time + at.back;
      wolf.foe = -1;
      record(town, state, { skill: 'wolves', from: { ...wolf.position }, level, radius: 0, touched: [], raven: i });
    }
  });
}
/** Whether the Valkyrie catches tree child `p`, struck down now: once ever for each, as many a day as her level. */
export function valkyrieCatches(town: CombatTown, p: Person): boolean {
  const level = Math.min(3, skillLevel(town, 'valkyrie'));
  if (!level || town.told.includes(valkyrieMark + p.id)) return false;
  const state = stateOf(town), day = roundOutlook(town)?.round ?? town.days;
  if (state.catchDay !== day) [state.catchDay, state.catches] = [day, 0];
  if (state.catches >= skillRules.valkyrie.catches[level - 1]) return false;
  ++state.catches;
  town.told.push(valkyrieMark + p.id);
  state.caught.push({ id: p.id, at: town.time + skillRules.valkyrie.back[level - 1] });
  record(town, state, { skill: 'valkyrie', from: { ...p.position }, level, radius: 0, touched: [] });
  p.health = 0.01;
  p.inside = true;
  p.path = [];
  p.swing = null;
  p.foe = -1;
  return true;
}
/** A tree child the Valkyrie has caught (`valkyrie:<id>` in `town.told`) cannot be caught again. */
export const valkyrieMark = 'valkyrie:';
/** Those she holds are set down alive at their own home, else the nearest fire or home, else beside Odin. */
function setDown(town: CombatTown, odin: Person, state: SkillState): void {
  if (!state.caught.length) return;
  for (const c of state.caught.filter((c) => c.at <= town.time)) {
    const p = town.folk.find((q) => q.id === c.id);
    if (!p) continue;
    const home = ownHome(town, p) ?? nearestCampfire(town.placed, p.position, Infinity),
      at = town.grid.nearestWalkable(home ? home.center : odin.position);
    p.position = at;
    p.inside = false;
    p.health = skillRules.valkyrie.health;
    record(town, state, { skill: 'valkyrie', from: { ...at }, level: 0, radius: 0, touched: [], to: { ...at } });
  }
  state.caught = state.caught.filter((c) => c.at > town.time);
}
const casters: Record<CastId, (town: CombatTown, odin: Person, state: SkillState, level: number) => boolean> = {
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
  flingFeathers(town, odin, state);
  hurlFirstSpear(town, odin, state);
  runWolves(town, odin, state, 1 / 60);
  setDown(town, odin, state);
  for (const id of skillIds) {
    const level = skillLevel(town, id);
    if (!level || town.time < (state.ready.get(id) ?? 0)) continue;
    if (casters[id](town, odin, state, level)) state.ready.set(id, town.time + everyOf(id, level));
    // Nothing for it now: it looks again in a moment rather than every tick.
    else state.ready.set(id, town.time + 0.25);
  }
}
