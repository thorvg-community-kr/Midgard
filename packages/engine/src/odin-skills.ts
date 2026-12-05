// Odin's automatic skills, an experiment behind the switch `odinSkills` (`experiments.ts`). The user, 2026-12-01:
// "diversifying Odin's skills" and "Make Odin's skills automatic too." No keys, no aiming, no buttons: each skill is
// gained and raised as a level card (`odin-skill-rows.ts`, read by `odin-perks.ts`) and acts by itself. On 2026-12-02
// the user cut them down: "Let's not put in Odin's Gungnir, lightning and such. Just take out Odin's skills Gungnir,
// lightning, area attacks, all of them. Just runes / ravens / wolves, that is enough.", then "Having chain lightning
// seems good." So three are left. Chain lightning ("when he attacks with the spear (it is an option that strengthens
// the normal attack), it chains to 2, 4, 8 enemies") is no cast but leaps on from each of his own spear blows
// (`chainFromBlow`, called on the blow's contact). The ravens
// ("Summon ravens → ravens around [Odin] → the ravens perform a ranged attack flinging feathers"), always two about him,
// each flinging its feathers on its own cooldown (`flingFeathers`), and Geri and Freki ("Add the two wolves"), who fight
// beside him (`runWolves`). An older save's entries for the skills that went (Gungnir thrown, Grasping roots, War cry,
// Mending pulse, the first spear, the Valkyrie) are counted as choices made and do nothing.
// Deterministic (no roll at all) and transient: nothing of them is saved.
import { blowTempo } from './swing';
import { experiment } from './experiments';
import { distance, type Point } from './geometry';
import { ledPosition, shotStrikeSwitch } from './swing';
import { nearestCatchable } from './blow-area';
import { creaturesNear } from './nearby-units';
import { bounded, inPlay } from './play-area';
import { siegeRaids } from './raid-progression';
import { lairBreed } from './town-monsters';
import { f32 as f } from './numeric';
import { odinOf } from './odin-identity';
import { perkCount } from './odin-perks';
import type { Monster, Person } from './person';
import { StrikeKind } from './strike-kind';
import type { CombatTown } from './town-monsters';

/** Tiles about a feather's landing within which a body takes it. */
const featherCatch = 0.45;
export const skillRules = {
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
  /** Geri and Freki: their pace (tiles a second), how far from Odin they take up a foe, how far they bite, the seconds
   * between bites, the arc of a bite (radians) and how many it takes, and by level (first, then each level more) a bite's
   * hurt against his own blow, their health (a tree child's is 1) and the seconds before a fallen wolf is back. */
  wolves: { pace: 2.4, notice: 4.5, bite: 1, every: 0.9, arc: (2 * Math.PI) / 3, most: 3, power: 0.5, powerGrow: 0.15,
    health: 3, healthGrow: 0.75, back: 20, backGrow: -2.5, side: 0.9 },
};
export type SkillId = 'chain' | 'ravens' | 'wolves';
/** A skill's level: how many times its card was chosen (a rare card counts twice). */
export const skillLevel = (town: CombatTown, id: SkillId): number => (experiment('odinSkills') ? perkCount(town, 'odinskill:' + id) : 0);

/** One act, for the picture and the sound: a raven's feather flung, or a wolf falling. */
export interface SkillCast {
  serial: number;
  skill: SkillId;
  at: number;
  from: Point;
  level: number;
  radius: number;
  /** A feather: where it flies, when it leaves the raven and how long it flies. */
  to?: Point;
  release?: number;
  flight?: number;
  touched: Point[];
  /** A raven's feather: which raven of the ring flung it; a wolf: which wolf fell. */
  raven?: number;
}
interface SkillState {
  casts: SkillCast[];
  next: number;
  /** When each raven may next fling a feather, and the feathers in flight (a hit as each lands). */
  ravens: number[];
  feathers: { at: number; creature: number; damage: number; to?: Point }[];
  wolves: Wolf[];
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
  if (!state) states.set(town, (state = { casts: [], next: 0, ravens: [], feathers: [], wolves: [] }));
  return state;
}
/** The acts of the last few seconds, oldest first. */
export const skillCasts = (town: CombatTown): readonly SkillCast[] => states.get(town)?.casts ?? [];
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
  const { leaps, shares } = chainAt(level), hop = skillRules.chain.hop, blow = town.blowStrength(odin) * blowTempo(),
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
        // A feather takes whoever is where it lands (`ledPosition`), else falls on the ground.
        const m = p.to ? nearestCatchable(town, p.to, featherCatch) : town.beasts.find((b) => b.id === p.creature);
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
      const flight = distance(from, target.position) / r.pace, to = shotStrikeSwitch.homing ? undefined : ledPosition(target, flight);
      state.feathers.push({ at: town.time + flight, creature: target.id, damage: f(town.blowStrength(odin) * r.power), to });
      record(town, state, { skill: 'ravens', from, level, radius: r.reach, touched: [], to: { ...(to ?? target.position) }, release: town.time, flight, raven: i });
    }
    state.ravens[i] = town.time + every;
  }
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
/** Each tick: the ravens fling and the wolves run and bite. */
export function castOdinSkills(town: CombatTown): void {
  if (!experiment('odinSkills')) return;
  const odin = odinOf(town);
  if (!odin || odin.health <= 0 || odin.downedAt >= 0 || odin.inside) return;
  const state = stateOf(town);
  flingFeathers(town, odin, state);
  runWolves(town, odin, state, 1 / 60);
}
