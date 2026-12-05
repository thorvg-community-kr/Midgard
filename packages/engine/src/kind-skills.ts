// Skills of merged tree children, an experiment behind the switch `kindUpgrades` (`experiments.ts`). The user,
// 2026-12-01: "Separate clothes for each branch / weapons and equipment that change on upgrade. And skills unlocked
// at each upgrade (used automatically on each cooldown)." A tree child of the second tier (`sprout-merge.ts`) has its
// kind's first skill, one of the third tier its second too (or a stronger form of the first). No buttons and no
// aiming: like Odin's own (`odin-skills.ts`), each casts by itself on its cooldown when there is something for it.
// A skill is played as the unit's swing (`swing.ts`: from its start to its end nothing else moves or turns the unit),
// and lands at that swing's contact. The melee skills are the Codex session's (2026-11-30) as the user judged them; the
// ranged ones were redesigned so the archer's or the mage's own body commits to the skill and what it sends is thick
// and makes the struck react. Workers' skills are work. Deterministic (no roll; `hash01` of the seed) and transient:
// cooldowns, casts and shots in flight are kept in memory only, so a load starts every cooldown again.
import { catchable } from './blow-area';
import { MonsterRank } from './combat-events';
import { pushAway } from './combat-shove';
import { combatItem } from './equipment';
import { experiment } from './experiments';
import { distance, type Point } from './geometry';
import { chill } from './masteries';
import { creaturesNear, unitsMoved } from './nearby-units';
import { f32 as f, hash01 } from './numeric';
import { holdFast } from './odin-skill-rows';
import { perkCount } from './odin-perks';
import { Activity, Calling, type Monster, type Person } from './person';
import { isTreeBorn, sproutTier } from './sprout-rules';
import { StrikeKind } from './strike-kind';
import { actionTick, ledPosition, shotStrikeSwitch, swinging } from './swing';
import type { CombatTown } from './town-monsters';
import { unitTypeOf } from './unit-types';
import { varietyOf, varietyPower } from './kind-varieties';
import { giveRuneWard, runeWarded } from './aesir-guard';
import { lightPatch, setBurning } from './mage-spells';
import type { TownState } from './town-state';
import { activeWorkStroke } from './work-stroke';
import { landOpener } from './leap-opener';
import { setRhythm } from './work-rhythm';

/** Tiles about an arcane mote's landing within which a body takes it. */
const moteCatch = 0.4;
export type KindSkillId = 'timber' | 'builder' | 'charge' | 'glide' | 'riposte' | 'leap' | 'slam' | 'lift' | 'pin' | 'storm'
  | 'runner' | 'hammer' | 'orb' | 'fan' | 'fireball' | 'missiles' | 'ward' | 'opener';
/** A pair is [second tier, third tier]. Times in seconds, ways in tiles, `power` against the unit's own blow. */
export const kindSkillRules = {
  /** Timber rhythm: for `lasts` its felling and mining count `factor` times; a third tier's builds and roads too, and
   * every tree child building beside it (within `crew`) works `crewFactor` times as fast meanwhile. */
  timber: { every: 8, lasts: 1.6, factor: 2 },
  builder: { crew: 2.2, crewFactor: 1.5 },
  /** Piercing charge (spear): lowers the spear and drives through a line. The rushes travel half as far since
   * 2026-12-06 (the user: "the melee ones' rush is too long; halve it"): they were 2.4 to 3.2 and 3.2 to 3.8 tiles. */
  charge: { every: 5, start: 2.2, wind: 0.22, go: 0.26, after: 0.3, travel: [1.2, 1.6], width: 0.5, most: [4, 6], power: 1.5, push: [0.25, 0.55] },
  /** Passing thrust (sword): a gliding thrust through the line, farther than the charge, ending past it. */
  glide: { every: 4.5, start: 2.4, wind: 0.16, go: 0.3, after: 0.3, travel: [1.6, 1.9], beyond: 0.5, width: 0.45, most: [4, 6], power: 1.5 },
  /** Guard riposte (sword, third tier): a bite it is ready for is parried at once and answered along a short line a
   * moment later, as the guard comes down into the thrust. */
  riposte: { every: 4, wind: 0.14, length: 0.36, reach: 1.7, width: 0.45, most: 3, power: 2 },
  /** Leaping chop (axe): leaps onto the thickest of them and chops as it lands. */
  leap: { every: 4.5, start: 4, wind: 0.18, go: 0.36, after: 0.3, travel: [2.4, 3], radius: [0.95, 1.35], most: [4, 7], power: 1.6 },
  /** Leaping slam (maul warrior): leaps, smashes down and a shockwave throws them back. */
  slam: { every: 5, start: 4.2, wind: 0.22, go: 0.38, after: 0.36, travel: [2.2, 2.6], radius: [1.6, 1.9], most: [6, 8], power: 1.2, push: 0.6, stun: 0.8 },
  /** Rising blow (maul warrior, third tier): lifts the enemies before it; they fall back and are hurt again. */
  lift: { every: 6, start: 2, wind: 0.3, after: 0.35, reach: 1.4, most: 3, power: 1, fall: 0.9, fallPower: 0.8 },
  /** Pinning shot (archer): a long draw on one knee; one heavy arrow flies flat through a line and pins the last. */
  pin: { every: 4.5, start: 7, wind: 0.6, after: 0.3, reach: 7, width: 0.45, most: [4, 6], power: 1.4, push: 0.3, pin: 1.5, speed: 16 },
  /** Arrow storm (archer, third tier): looses high three times; a strip of arrows falls across the thickest of them,
   * stays stuck in the ground a moment and what stands in it stumbles. */
  storm: { every: 7, start: 8, wind: 0.7, after: 0.3, fall: 0.45, arrows: 9, length: 3.4, spread: 0.06, radius: 0.55, most: 2, power: 0.9 },
  /** Fire runner (fire and ice mages): strikes the ground; a low wall of flame runs out along it, burning and knocking
   * aside; an ice mage's wall is rime and chills what it takes. Longer, wider and harder at the third tier. */
  runner: { every: 5, start: 4.6, wind: 0.5, after: 0.3, reach: [4.6, 5.6], width: [0.6, 0.8], speed: 7, power: [1.3, 1.7], push: 0.4 },
  /** Thor's hammer (lightning mage): a held cast; one thick bolt falls on the thickest of them and knocks them flat.
   * Wider and harder at the third tier. */
  hammer: { every: 8, start: 7, wind: 0.9, after: 0.35, radius: [1.2, 1.5], most: [7, 10], power: [2, 2.5], push: 0.6, down: 0.7 },
  // Each element's third-tier skill is thrown and flies (the user, 2026-12-03: "I'd like them to be thrown/flown rather
  // than falling from above. Lightning: chain / speed. Ice: debuff / icicle. Fire: damage over time (burning) /
  // fireball. And I'd like there to be common spells too."); every mage has Arcane missiles, and Rune ward once chosen.
  /** Ball lightning (lightning mage, third tier): a slow orb thrown along a line; every `zap` seconds it snaps at the
   * `zaps` nearest within `near` of it, and it bursts where it ends. */
  orb: { every: 8, start: 6, wind: 0.45, after: 0.3, reach: 5.5, speed: 4, zap: 0.25, near: 1.4, zaps: 2, power: 0.7, burst: 1.2, most: 5, burstPower: 1 },
  /** Icicle fan (ice mage, third tier): seven icicles thrown in a fan over `arc` radians; each strikes the first it
   * meets and chills it deep. */
  fan: { every: 6, start: 5, wind: 0.42, after: 0.3, icicles: 7, arc: 1.1, reach: 5, width: 0.35, speed: 14, power: 0.9, chill: 0.45, chillSeconds: 2 },
  /** Great fireball (fire mage, third tier): a big fireball lobbed at the thickest of them; it bursts, sets what it
   * takes burning (`burn` of the blow a second) and leaves the ground burning for `patch` seconds. */
  fireball: { every: 7, start: 6.5, wind: 0.48, after: 0.3, speed: 7, radius: 1.5, most: 8, power: 1.6, burn: 0.3, burnSeconds: 3, patch: 3 },
  /** Arcane missiles (every mage): a volley of small motes, each at a different enemy near, at the mage's own share. */
  missiles: { every: 7, start: 5, wind: 0.3, after: 0.25, count: 3, speed: 9, power: 0.3 },
  /** Rune ward (every mage, once chosen): a rune thrown to a hurt ally in a fight; its next blow comes through at
   * `share` by the card's level, within `lasts` seconds. */
  ward: { every: 9, reach: 4.5, below: 0.7, foe: 2, wind: 0.3, after: 0.25, speed: 8, lasts: 8, share: [0.4, 0.3, 0.2] },
  /** Enemies within this of a mark count toward the thickest place. */
  crowd: 1.3,
  /** The nearest enemies weighed for the thickest place. */
  weigh: 6,
  /** Seconds the casts are kept for the picture. */
  kept: 4,
};
const ranged: ReadonlySet<KindSkillId> = new Set(['pin', 'storm', 'runner', 'hammer', 'orb', 'fan', 'fireball', 'missiles', 'ward']);
const moving: ReadonlySet<KindSkillId> = new Set(['charge', 'glide', 'leap', 'slam', 'opener']);

/** The skills a tree child has by its kind, the weapon it was born with and its tier, the first first. */
export function kindSkillsOf(town: TownState, p: Person): KindSkillId[] {
  if (!experiment('kindUpgrades') || !isTreeBorn(p)) return [];
  const variety = varietyOf(town, p), tier = sproutTier(p), third = tier >= 3;
  // Every mage has the common spells from its birth; each element its own skill at the second tier and another at the
  // third. A healer has only the common ones beside its mend (`sprout-healing.ts`).
  if (unitTypeOf(p) === 'mage') {
    const common: KindSkillId[] = perkCount(town, 'units:ward') > 0 ? ['missiles', 'ward'] : ['missiles'];
    if (variety === 'healer' || tier < 2) return common;
    // A lightning mage calls Thor's hammer down; fire and ice mages send a runner along the ground, each stronger at
    // the third tier, where each element also throws its own: ball lightning, an icicle fan, a great fireball.
    const first: KindSkillId = variety === 'lightning' ? 'hammer' : 'runner',
      thrown: KindSkillId = variety === 'lightning' ? 'orb' : variety === 'ice' ? 'fan' : 'fireball';
    return third ? [...common, first, thrown] : [...common, first];
  }
  // A skald grows its own gift with its tier instead (`skald-song.ts`).
  if (variety === 'skald' || tier < 2) return [];
  switch (unitTypeOf(p)) {
    case 'worker': return third ? ['timber', 'builder'] : ['timber'];
    case 'archer': return third ? ['pin', 'storm'] : ['pin'];
    case 'warrior': {
      const visual = combatItem(p)?.visual;
      if (visual === 'spear') return ['charge'];
      if (visual === 'axe') return ['leap'];
      // A maul warrior, the old breaker: a leaping slam, and at the third tier a rising blow.
      if (visual === 'mace') return third ? ['slam', 'lift'] : ['slam'];
      return third ? ['glide', 'riposte'] : ['glide'];
    }
  }
  return [];
}

/** One cast as the picture plays it. */
export interface KindCast {
  serial: number;
  skill: KindSkillId;
  person: number;
  tier: number;
  start: number;
  contact: number;
  end: number;
  from: Point;
  /** Where the unit lands, the line's end, the strip's middle or the bolt's mark. */
  to: Point;
  /** Arrow storm: each arrow's spot and when it lands. */
  falls: { at: number; x: number; y: number }[];
  radius: number;
  /** Filled at the contact: where each enemy struck stood. */
  touched: Point[];
  /** Guard riposte: the enemy whose bite it parried. */
  foe?: number;
  /** Arcane missiles and rune ward: who each of `falls` flies to (a creature's id, or the warded ally's). */
  marks?: number[];
  /** A leaping strike (`leap-opener.ts`): seconds of its flight before the contact, its card's level and foe. */
  go?: number;
  level?: number;
  /** A charge or a glide: the enemies its body has already met on the way. */
  passed?: Set<number>;
}
interface Pending {
  at: number;
  person: Person;
  foe: Monster | null;
  spot: Point;
  radius: number;
  most: number;
  power: number;
  push: number;
  from: Point;
  pin: number;
  slow: boolean;
  kind: StrikeKind;
  /** A fire spell's burn on what it takes: its share of the blow a second, and for how long. */
  burn?: number;
  burnSeconds?: number;
  /** An ice spell's chill (pace kept, seconds) and a frost nova's hold. */
  chill?: readonly [number, number];
  hold?: number;
  /** A great fireball leaves its ground burning: the patch's radius and how long. */
  patch?: readonly [number, number];
  /** A rune ward thrown to this ally. */
  ward?: Person;
}
interface SkillState {
  ready: WeakMap<Person, Map<KindSkillId, number>>;
  casts: KindCast[];
  /** The cast each unit is playing, by its id. */
  playing: Map<number, KindCast>;
  pending: Pending[];
  /** Enemies lifted by a rising blow: when they rose and fall. */
  lifted: WeakMap<Monster, { up: number; down: number }>;
  next: number;
  rhythm: Set<Person>;
}
const states = new WeakMap<CombatTown, SkillState>();
function stateOf(town: CombatTown): SkillState {
  let state = states.get(town);
  if (!state)
    states.set(town, (state = { ready: new WeakMap(), casts: [], playing: new Map(), pending: [], lifted: new WeakMap(), next: 0, rhythm: new Set() }));
  return state;
}
/** The casts of the last few seconds, oldest first, for the picture. */
export const kindCasts = (town: CombatTown): readonly KindCast[] => states.get(town)?.casts ?? [];
/** The cast `p` is playing now, if any. */
export function castOf(town: CombatTown, p: Person): KindCast | undefined {
  const cast = states.get(town)?.playing.get(p.id);
  return cast && town.time < cast.end ? cast : undefined;
}
/** How high a lifted enemy is now: 0 on the ground, 1 at the top of its rise. */
export function liftOf(town: CombatTown, m: Monster): number {
  const lift = states.get(town)?.lifted.get(m);
  if (!lift || town.time >= lift.down || town.time < lift.up) return 0;
  return Math.sin((Math.PI * (town.time - lift.up)) / (lift.down - lift.up));
}
/** Skill casts and enemies struck, since the town was made; for the studies. */
export const kindSkillTally = { casts: 0, struck: 0, fighting: 0, blocked: {} as Record<string, number> };
const blocked = (why: string) => void (kindSkillTally.blocked[why] = (kindSkillTally.blocked[why] ?? 0) + 1);

/**
 * The training ground's skill drills (`training-ground.ts`; the user, 2026-12-02: "Make the Train costs increase step by
 * step. Skills and such too: unit skills."): merging still opens a kind's skills, and each level of its drill
 * (`units:skill-<kind>`) makes them strike `power` harder and come `wait` sooner.
 */
export const drillRules = { power: 0.2, wait: 0.08 };
const drill = (town: CombatTown, p: Person): number => perkCount(town, 'units:skill-' + unitTypeOf(p));
const drillPower = (town: CombatTown, p: Person): number => 1 + drillRules.power * drill(town, p);
const drillWait = (town: CombatTown, p: Person): number => Math.max(0.5, 1 - drillRules.wait * drill(town, p));
const pair = (v: number | readonly number[], tier: number): number => (typeof v === 'number' ? v : v[Math.min(v.length - 1, tier - 2)]);
const foeOf = (m: Monster): boolean => catchable(m) && (m.raider || m.angry);
function readyAt(state: SkillState, town: CombatTown, p: Person, skill: KindSkillId): number {
  let map = state.ready.get(p);
  if (!map) state.ready.set(p, (map = new Map()));
  let at = map.get(skill);
  if (at === undefined) {
    // A new tier waits a little, each by its own share, so a merge does not fire everything on one tick.
    at = town.time + 0.3 + hash01(town.world.seed(), p.id, skill.length, 0x5c11) * 0.7;
    map.set(skill, at);
  }
  return at;
}
const setReady = (state: SkillState, p: Person, skill: KindSkillId, at: number) => state.ready.get(p)!.set(skill, at);

/** A skill's hit on one enemy: seen, heard and counted as the unit's blow. */
function hit(town: CombatTown, p: Person, m: Monster, power: number, kind: StrikeKind, from: Point, primary: boolean): void {
  if (!catchable(m)) return;
  const at = { ...m.position }, damage = town.blowAgainst(m, f(town.blowStrength(p) * power * drillPower(town, p)));
  p.swingAt = town.time;
  town.hurtCreature(m, damage, p);
  if (!m.raider) m.angry = true;
  ++kindSkillTally.struck;
  town.blows.push({
    serial: town.nextBlow++, from: { ...from }, to: at, creature: m.id, damage: Math.round(f(damage * 10)),
    onPerson: false, ranged: false, at: town.time, person: p.id, attacker: p.id, strike: kind, primary,
  });
}
/** How far `q` lies from the segment `a`–`b`, and how far along it. */
function offLine(q: Point, a: Point, b: Point): { off: number; along: number } {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy,
    t = len > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len)) : 0;
  return { off: Math.hypot(q.x - a.x - dx * t, q.y - a.y - dy * t), along: t * Math.sqrt(len) };
}
/** Enemies within `width` of the segment, the nearest along it first, at most `most`. */
function alongLine(town: CombatTown, a: Point, b: Point, width: number, most: number): { m: Monster; along: number }[] {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, out: { m: Monster; along: number }[] = [];
  for (const m of creaturesNear(town, mid, distance(a, b) / 2 + width + 0.5)) {
    if (!foeOf(m)) continue;
    const { off, along } = offLine(m.position, a, b);
    if (off <= width) out.push({ m, along });
  }
  return out.sort((x, y) => x.along - y.along || x.m.id - y.m.id).slice(0, most);
}
function within(town: CombatTown, at: Point, radius: number, most: number): Monster[] {
  const out: { m: Monster; gap: number }[] = [];
  for (const m of creaturesNear(town, at, radius)) {
    if (!foeOf(m)) continue;
    const gap = distance(m.position, at);
    if (gap <= radius) out.push({ m, gap });
  }
  return out.sort((x, y) => x.gap - y.gap || x.m.id - y.m.id).slice(0, most).map((e) => e.m);
}
/** Among the nearest enemies within `reach` of `p`, the one with the most others round it; null if none. */
function thickest(town: CombatTown, p: Person, reach: number): Monster | null {
  const near: { m: Monster; gap: number }[] = [];
  for (const m of creaturesNear(town, p.position, reach)) {
    if (!foeOf(m)) continue;
    const gap = distance(m.position, p.position);
    if (gap <= reach) near.push({ m, gap });
  }
  near.sort((a, b) => a.gap - b.gap || a.m.id - b.m.id);
  let best: Monster | null = null, most = -1;
  for (const { m } of near.slice(0, kindSkillRules.weigh)) {
    const n = within(town, m.position, kindSkillRules.crowd, 99).length;
    if (n > most) {
      best = m;
      most = n;
    }
  }
  return best;
}
/** The farthest walkable point from `from` toward `to` on the unit's own ground, in tenths of a tile. */
export function reachable(town: CombatTown, from: Point, to: Point): Point {
  const gap = distance(from, to), steps = Math.max(1, Math.ceil(gap / 0.1));
  let last = { ...from };
  for (let i = 1; i <= steps; ++i) {
    const at = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
    if (!town.grid.walkable(at)) break;
    last = at;
  }
  return last;
}
const toward = (from: Point, to: Point, length: number): Point => {
  const gap = distance(from, to) || 1;
  return { x: from.x + ((to.x - from.x) / gap) * length, y: from.y + ((to.y - from.y) / gap) * length };
};

/** The hurt ally a rune ward is for: one of Odin's within reach, under `below` of its health, not warded and with a
 * foe at its side; the most hurt first. */
function wardFor(town: CombatTown, p: Person): Person | null {
  const r = kindSkillRules.ward;
  let best: Person | null = null;
  for (const q of town.folk) {
    if (q.health <= 0 || q.health >= r.below || q.inside || q.downedAt >= 0 || q.faction !== p.faction || runeWarded(q, town.time) ||
      distance(q.position, p.position) > r.reach || !within(town, q.position, r.foe, 1).length) continue;
    if (!best || q.health < best.health || (q.health === best.health && q.id < best.id)) best = q;
  }
  return best;
}
/** Begins a leaping strike (`leap-opener.ts`) as `p`'s swing, flying `go` seconds of its `wind` from where it stands to `to`. */
export function recordOpener(town: CombatTown, p: Person, wind: number, go: number, after: number, to: Point, radius: number, level: number, foe: number): KindCast {
  const cast = record(town, stateOf(town), p, 'opener', wind, after, p.position, to, radius);
  cast.go = go;
  cast.level = level;
  cast.foe = foe;
  --kindSkillTally.casts;
  return cast;
}
function record(town: CombatTown, state: SkillState, p: Person, skill: KindSkillId, wind: number, after: number, from: Point, to: Point,
  radius = 0, falls: KindCast['falls'] = []): KindCast {
  const start = town.time, contact = start + actionTick(wind), end = contact + actionTick(after),
    cast: KindCast = { serial: state.next++, skill, person: p.id, tier: sproutTier(p), start, contact, end, from: { ...from }, to: { ...to }, falls, radius, touched: [] };
  state.casts.push(cast);
  state.playing.set(p.id, cast);
  ++kindSkillTally.casts;
  // The skill is the unit's swing: nothing else moves, turns or acts it until its end.
  p.swing = { start, contact, end, foe: -1, gate: -1, ranged: ranged.has(skill), landed: null, skill };
  p.ready = Math.max(p.ready, end);
  p.path = [];
  return cast;
}

/** Begins `skill` for `p` if there is something for it now: null when it did, else why not. */
function begin(town: CombatTown, state: SkillState, p: Person, skill: KindSkillId): string | null {
  const tier = sproutTier(p), r = kindSkillRules;
  switch (skill) {
    case 'charge':
    case 'glide': {
      const rules = skill === 'charge' ? r.charge : r.glide, foe = thickest(town, p, rules.start);
      if (!foe) return 'none';
      const gap = distance(p.position, foe.position),
        length = Math.min(pair(rules.travel, tier), gap + (skill === 'glide' ? r.glide.beyond : 0.2)),
        to = reachable(town, p.position, toward(p.position, foe.position, length));
      if (distance(p.position, to) < 0.8) return 'short';
      record(town, state, p, skill, rules.wind + rules.go, rules.after, p.position, to);
      return null;
    }
    case 'leap':
    case 'slam': {
      const rules = skill === 'leap' ? r.leap : r.slam, foe = thickest(town, p, rules.start);
      if (!foe) return 'none';
      const gap = distance(p.position, foe.position),
        to = reachable(town, p.position, toward(p.position, foe.position, Math.min(pair(rules.travel, tier), Math.max(0, gap - 0.35))));
      record(town, state, p, skill, rules.wind + rules.go, rules.after, p.position, to, pair(rules.radius, tier));
      return null;
    }
    case 'lift': {
      const foe = thickest(town, p, r.lift.start);
      if (!foe) return 'none';
      record(town, state, p, skill, r.lift.wind, r.lift.after, p.position, toward(p.position, foe.position, r.lift.reach), r.lift.reach);
      return null;
    }
    case 'pin': {
      const foe = thickest(town, p, r.pin.start);
      if (!foe) return 'none';
      record(town, state, p, skill, r.pin.wind, r.pin.after, p.position, toward(p.position, foe.position, r.pin.reach));
      return null;
    }
    case 'runner': {
      const foe = thickest(town, p, r.runner.start);
      if (!foe) return 'none';
      record(town, state, p, skill, r.runner.wind, r.runner.after, p.position, toward(p.position, foe.position, pair(r.runner.reach, tier)));
      return null;
    }
    case 'hammer': {
      const foe = thickest(town, p, r.hammer.start);
      if (!foe) return 'none';
      const radius = pair(r.hammer.radius, tier);
      if (within(town, foe.position, radius, 3).length < 3) return 'thin';
      record(town, state, p, skill, r.hammer.wind, r.hammer.after, p.position, { ...foe.position }, radius);
      return null;
    }
    case 'orb': {
      const foe = thickest(town, p, r.orb.start);
      if (!foe) return 'none';
      record(town, state, p, skill, r.orb.wind, r.orb.after, p.position, toward(p.position, foe.position, r.orb.reach), r.orb.burst);
      return null;
    }
    case 'fan': {
      const foe = thickest(town, p, r.fan.start);
      if (!foe) return 'none';
      record(town, state, p, skill, r.fan.wind, r.fan.after, p.position, toward(p.position, foe.position, r.fan.reach));
      return null;
    }
    case 'fireball': {
      const foe = thickest(town, p, r.fireball.start);
      if (!foe) return 'none';
      record(town, state, p, skill, r.fireball.wind, r.fireball.after, p.position, { ...foe.position }, r.fireball.radius);
      return null;
    }
    case 'missiles': {
      if (!within(town, p.position, r.missiles.start, 1).length) return 'none';
      record(town, state, p, skill, r.missiles.wind, r.missiles.after, p.position, p.position);
      return null;
    }
    case 'ward': {
      const ally = wardFor(town, p);
      if (!ally) return 'none';
      record(town, state, p, skill, r.ward.wind, r.ward.after, p.position, { ...ally.position }).marks = [ally.id];
      return null;
    }
    case 'storm': {
      const foe = thickest(town, p, r.storm.start);
      if (!foe) return 'none';
      if (within(town, foe.position, kindSkillRules.crowd, 3).length < 3) return 'thin';
      const rules = r.storm, mid = { ...foe.position }, gap = distance(p.position, mid) || 1,
        // The strip lies across the archer's line through the thickest place.
        ax = -(mid.y - p.position.y) / gap, ay = (mid.x - p.position.x) / gap,
        seed = town.world.seed(), serial = state.next, contact = town.time + actionTick(rules.wind),
        falls: KindCast['falls'] = [];
      for (let i = 0; i < rules.arrows; ++i) {
        const along = (i / (rules.arrows - 1) - 0.5) * rules.length + (hash01(seed, serial, i, 0x570a) - 0.5) * 0.3,
          off = (hash01(seed, serial, i, 0x570b) - 0.5) * 0.8,
          order = hash01(seed, serial, i, 0x570c);
        falls.push({ at: contact + rules.fall + order * rules.spread * rules.arrows, x: mid.x + ax * along - ay * off, y: mid.y + ay * along + ax * off });
      }
      record(town, state, p, skill, rules.wind, rules.after, p.position, mid, rules.length / 2, falls);
      return null;
    }
  }
  return 'none';
}

/** A skill's contact: what it strikes, or what it sends. Called from the unit's swing (`landSwing` in `town-tick.ts`). */
export function landKindSkill(town: CombatTown, p: Person): boolean {
  const state = states.get(town), cast = state?.playing.get(p.id);
  if (!state || !cast) return false;
  const r = kindSkillRules, tier = cast.tier, struck: Monster[] = [];
  const strikeAll = (list: Monster[], power: number, kind: StrikeKind, from: Point) =>
    list.forEach((m, i) => {
      struck.push(m);
      cast.touched.push({ ...m.position });
      hit(town, p, m, power, kind, from, i === 0);
    });
  switch (cast.skill) {
    case 'charge':
    case 'glide':
      passBy(town, p, cast);
      break;
    case 'riposte': {
      const r2 = r.riposte, beast = cast.foe !== undefined ? town.creatureTarget(cast.foe) : null,
        list = alongLine(town, cast.from, cast.to, r2.width, r2.most).map((e) => e.m);
      if (beast && !list.includes(beast) && foeOf(beast) && distance(beast.position, cast.from) <= r2.reach + 0.5) list.unshift(beast);
      strikeAll(list.slice(0, r2.most), r2.power, StrikeKind.Pierce, cast.from);
      break;
    }
    case 'opener':
      landOpener(town, p, cast);
      break;
    case 'leap':
      strikeAll(within(town, cast.to, cast.radius, pair(r.leap.most, tier)), r.leap.power, StrikeKind.Cleave, cast.to);
      break;
    case 'slam': {
      const list = within(town, cast.to, cast.radius, pair(r.slam.most, tier));
      strikeAll(list, r.slam.power, StrikeKind.Crush, cast.to);
      for (const m of list) {
        if (m.health <= 0 || m.rank === MonsterRank.Guardian || m.rank === MonsterRank.Den) continue;
        m.ready = Math.max(m.ready, town.time + r.slam.stun);
        pushAway(town, m, cast.to, r.slam.push);
      }
      break;
    }
    case 'lift': {
      const list = within(town, cast.to, r.lift.reach, r.lift.most);
      strikeAll(list, r.lift.power, StrikeKind.Crush, cast.from);
      for (const m of list) {
        if (m.health <= 0 || m.rank === MonsterRank.Guardian || m.rank === MonsterRank.Den) continue;
        state.lifted.set(m, { up: town.time, down: town.time + r.lift.fall });
        holdFast(m, town.time + r.lift.fall);
        state.pending.push({ at: town.time + r.lift.fall, person: p, foe: m, spot: m.position, radius: 0, most: 1, power: r.lift.fallPower, push: 0, from: m.position, pin: 0, slow: false, kind: StrikeKind.Crush });
      }
      break;
    }
    case 'pin': {
      const list = alongLine(town, cast.from, cast.to, r.pin.width, pair(r.pin.most, tier));
      list.forEach(({ m, along }, i) => {
        cast.touched.push({ ...m.position });
        state.pending.push({
          at: town.time + actionTick(along / r.pin.speed), person: p, foe: m, spot: { ...m.position }, radius: 0, most: 1, power: r.pin.power,
          push: r.pin.push, from: cast.from, pin: i === list.length - 1 ? r.pin.pin : 0, slow: false, kind: StrikeKind.Pierce,
        });
      });
      break;
    }
    case 'storm':
      for (const fall of cast.falls)
        state.pending.push({ at: fall.at, person: p, foe: null, spot: { x: fall.x, y: fall.y }, radius: r.storm.radius, most: r.storm.most, power: r.storm.power, push: 0, from: cast.from, pin: 0, slow: true, kind: StrikeKind.Single });
      break;
    case 'runner': {
      const rime = varietyOf(town, p) === 'ice';
      for (const { m, along } of alongLine(town, cast.from, cast.to, pair(r.runner.width, tier), 12)) {
        cast.touched.push({ ...m.position });
        state.pending.push({ at: town.time + actionTick(along / r.runner.speed), person: p, foe: m, spot: { ...m.position }, radius: 0, most: 1, power: pair(r.runner.power, tier), push: r.runner.push, from: aside(cast.from, cast.to, m.position), pin: 0, slow: rime, kind: StrikeKind.Splash });
      }
      break;
    }
    case 'hammer': {
      const list = within(town, cast.to, cast.radius, pair(r.hammer.most, tier));
      strikeAll(list, pair(r.hammer.power, tier), StrikeKind.Crush, cast.to);
      for (const m of list) {
        if (m.health <= 0 || m.rank === MonsterRank.Den) continue;
        if (m.rank !== MonsterRank.Guardian) holdFast(m, town.time + r.hammer.down);
        if (m.rank !== MonsterRank.Guardian) pushAway(town, m, cast.to, r.hammer.push);
      }
      break;
    }
    case 'orb': {
      // The orb rolls along its line snapping at what it passes, and bursts where it ends.
      const rules = r.orb, length = distance(cast.from, cast.to), lasts = length / rules.speed;
      for (let k = 1; k * rules.zap < lasts; ++k) {
        const u = (k * rules.zap) / lasts, at = { x: cast.from.x + (cast.to.x - cast.from.x) * u, y: cast.from.y + (cast.to.y - cast.from.y) * u };
        for (const m of within(town, at, rules.near, rules.zaps)) {
          cast.falls.push({ at: town.time + k * rules.zap, x: m.position.x, y: m.position.y });
          state.pending.push({ at: town.time + actionTick(k * rules.zap), person: p, foe: m, spot: { ...m.position }, radius: 0, most: 1, power: rules.power, push: 0, from: at, pin: 0, slow: false, kind: StrikeKind.Chain });
        }
      }
      state.pending.push({ at: town.time + actionTick(lasts), person: p, foe: null, spot: { ...cast.to }, radius: rules.burst, most: rules.most, power: rules.burstPower, push: 0, from: cast.to, pin: 0, slow: false, kind: StrikeKind.Splash });
      break;
    }
    case 'fan': {
      // Each icicle flies its own ray of the fan and strikes the first it meets, else falls at its end.
      const rules = r.fan, n = rules.icicles, way = Math.atan2(cast.to.y - cast.from.y, cast.to.x - cast.from.x), taken: Monster[] = [];
      for (let i = 0; i < n; ++i) {
        const a = way + (i / (n - 1) - 0.5) * rules.arc,
          end = { x: cast.from.x + Math.cos(a) * rules.reach, y: cast.from.y + Math.sin(a) * rules.reach },
          first = alongLine(town, cast.from, end, rules.width, 4).find((e) => !taken.includes(e.m));
        if (first) {
          taken.push(first.m);
          cast.touched.push({ ...first.m.position });
          cast.falls.push({ at: town.time + first.along / rules.speed, x: first.m.position.x, y: first.m.position.y });
          state.pending.push({ at: town.time + actionTick(first.along / rules.speed), person: p, foe: first.m, spot: { ...first.m.position }, radius: 0, most: 1, power: rules.power, push: 0, from: cast.from, pin: 0, slow: false, kind: StrikeKind.Pierce, chill: [rules.chill, rules.chillSeconds] });
        } else cast.falls.push({ at: town.time + rules.reach / rules.speed, x: end.x, y: end.y });
      }
      break;
    }
    case 'fireball': {
      const rules = r.fireball, flight = distance(cast.from, cast.to) / rules.speed;
      cast.falls.push({ at: town.time + flight, x: cast.to.x, y: cast.to.y });
      state.pending.push({ at: town.time + actionTick(flight), person: p, foe: null, spot: { ...cast.to }, radius: cast.radius, most: rules.most, power: rules.power, push: 0, from: cast.to, pin: 0, slow: false, kind: StrikeKind.Splash, burn: rules.burn, burnSeconds: rules.burnSeconds, patch: [cast.radius * 0.8, rules.patch] });
      break;
    }
    case 'missiles': {
      // Each mote at a different enemy among the nearest, round again if there are fewer; at the mage's own share.
      const rules = r.missiles, near = within(town, cast.from, rules.start, kindSkillRules.weigh), power = rules.power * varietyPower(town, p);
      cast.marks = [];
      for (let i = 0; i < rules.count && near.length; ++i) {
        const m = near[i % near.length], flight = distance(cast.from, m.position) / rules.speed,
          // A mote flies to where its mark will be and takes whoever is there (`ledPosition`).
          to = shotStrikeSwitch.homing ? { ...m.position } : ledPosition(m, flight);
        cast.marks.push(m.id);
        cast.falls.push({ at: town.time + flight, x: to.x, y: to.y });
        state.pending.push({ at: town.time + actionTick(flight), person: p, foe: shotStrikeSwitch.homing ? m : null, spot: to, radius: moteCatch, most: 1, power, push: 0, from: cast.from, pin: 0, slow: false, kind: StrikeKind.Single });
      }
      break;
    }
    case 'ward': {
      const ally = town.person(cast.marks?.[0] ?? -1);
      if (!ally || ally.health <= 0) break;
      const flight = distance(cast.from, ally.position) / r.ward.speed;
      cast.falls.push({ at: town.time + flight, x: ally.position.x, y: ally.position.y });
      state.pending.push({ at: town.time + actionTick(flight), person: p, foe: null, spot: ally.position, radius: 0, most: 0, power: 0, push: 0, from: cast.from, pin: 0, slow: false, kind: StrikeKind.Single, ward: ally });
      break;
    }
  }
  if (struck.length) unitsMoved(town);
  return true;
}
/** A point on the far side of the line from `q`, so a push from it sends `q` off the line, away from it. */
function aside(a: Point, b: Point, q: Point): Point {
  const dx = b.x - a.x, dy = b.y - a.y, side = Math.sign(dx * (q.y - a.y) - dy * (q.x - a.x)) || 1,
    len = Math.hypot(dx, dy) || 1;
  return { x: q.x + (dy / len) * side, y: q.y - (dx / len) * side };
}

/** Lands the hits whose time has come: arrows, flames and falls. */
function landPending(town: CombatTown, state: SkillState): void {
  if (!state.pending.length) return;
  let kept = 0;
  for (const hitting of state.pending) {
    if (town.time < hitting.at - 1e-6) {
      state.pending[kept++] = hitting;
      continue;
    }
    const p = hitting.person;
    if (hitting.ward) {
      // A rune ward lands on the ally it was thrown to.
      if (hitting.ward.health > 0) giveRuneWard(hitting.ward, town.time + kindSkillRules.ward.lasts, pair(kindSkillRules.ward.share, Math.min(3, perkCount(town, 'units:ward')) + 1));
      continue;
    }
    const after = (m: Monster) => {
      if (m.health <= 0) return;
      if (hitting.burn) setBurning(town, m, f(town.blowStrength(p) * drillPower(town, p) * hitting.burn), hitting.burnSeconds ?? 2, p);
      if (hitting.chill) chill(town, m, hitting.chill[0], hitting.chill[1]);
      if (hitting.hold && m.rank !== MonsterRank.Guardian && m.rank !== MonsterRank.Den) holdFast(m, town.time + hitting.hold);
    };
    if (hitting.foe) {
      const m = hitting.foe;
      if (!catchable(m)) continue;
      hit(town, p, m, hitting.power, hitting.kind, hitting.from, true);
      if (m.health > 0 && m.rank !== MonsterRank.Guardian && m.rank !== MonsterRank.Den) {
        if (hitting.push > 0) pushAway(town, m, hitting.from, hitting.push);
        if (hitting.pin > 0) holdFast(m, town.time + hitting.pin);
      }
      after(m);
    } else {
      within(town, hitting.spot, hitting.radius, hitting.most).forEach((m, i) => {
        hit(town, p, m, hitting.power, hitting.kind, hitting.from, i === 0);
        if (hitting.slow && m.health > 0) chill(town, m);
        after(m);
      });
      if (hitting.patch && hitting.burn)
        lightPatch(town, hitting.spot, hitting.patch[0], hitting.patch[1], f(town.blowStrength(p) * drillPower(town, p) * hitting.burn), 1, p);
    }
  }
  state.pending.length = kept;
}

/** A charge's or a glide's body meets whoever stands within its lane's width of where it is now: each is struck once,
 * as it is reached, up to the skill's most (never all at once at the end of the run). */
function passBy(town: CombatTown, p: Person, cast: KindCast): void {
  if (cast.skill !== 'charge' && cast.skill !== 'glide') return;
  const rules = kindSkillRules[cast.skill], passed = (cast.passed ??= new Set()), most = pair(rules.most, cast.tier);
  if (passed.size >= most) return;
  for (const m of within(town, p.position, rules.width + passReach, most - passed.size)) {
    if (passed.has(m.id)) continue;
    passed.add(m.id);
    cast.touched.push({ ...m.position });
    kindPasses.push(distance(m.position, p.position));
    hit(town, p, m, rules.power, StrikeKind.Pierce, cast.from, passed.size === 1);
    if (cast.skill === 'charge' && m.health > 0 && m.rank !== MonsterRank.Guardian)
      pushAway(town, m, aside(cast.from, cast.to, m.position), pair(kindSkillRules.charge.push, cast.tier));
  }
}
/** The body's own front past the lane's width. */
const passReach = 0.2;
/** For the studies: how far each enemy a charge or glide met stood from the body as it was struck. */
export const kindPasses: number[] = [];
/** Moves the units in the travel of a charge, a glide or a leap, along their way. */
function travel(town: CombatTown, state: SkillState): boolean {
  let moved = false;
  for (const [id, cast] of state.playing) {
    if (town.time >= cast.end) {
      state.playing.delete(id);
      continue;
    }
    if (!moving.has(cast.skill)) continue;
    const p = town.person(id);
    if (!p || p.health <= 0 || !p.swing || p.swing.skill !== cast.skill) {
      state.playing.delete(id);
      continue;
    }
    const go = cast.go ?? kindSkillRules[cast.skill as 'charge'].go,
      t = Math.max(0, Math.min(1, (town.time - (cast.contact - go)) / go)),
      eased = cast.skill === 'glide' ? 1 - (1 - t) * (1 - t) * (1 - t) : t * t * (3 - 2 * t);
    const at = { x: f(cast.from.x + (cast.to.x - cast.from.x) * eased), y: f(cast.from.y + (cast.to.y - cast.from.y) * eased) };
    if (at.x !== p.position.x || at.y !== p.position.y) {
      p.position = at;
      p.path = [];
      moved = true;
    }
    if (t > 0 && t < 1) passBy(town, p, cast);
  }
  return moved;
}

/** A merged worker's rhythm: while working, every so often its strokes count several times for a moment. */
function rhythm(town: CombatTown, state: SkillState, p: Person, skills: KindSkillId[]): void {
  const r = kindSkillRules.timber, building = skills.includes('builder'),
    harvesting = p.activity === Activity.Felling || p.activity === Activity.Mining,
    making = building && (p.activity === Activity.Building || p.activity === Activity.Roadwork),
    playing = state.playing.get(p.id);
  if (playing && town.time < playing.end) return;
  if (!(harvesting || making) || town.time < readyAt(state, town, p, 'timber')) return;
  setReady(state, p, 'timber', town.time + r.every * drillWait(town, p));
  const cast: KindCast = { serial: state.next++, skill: building ? 'builder' : 'timber', person: p.id, tier: sproutTier(p), start: town.time, contact: town.time,
    end: town.time + r.lasts, from: { ...p.position }, to: { ...p.position }, falls: [], radius: building ? kindSkillRules.builder.crew : 0, touched: [] };
  state.casts.push(cast);
  state.playing.set(p.id, cast);
  ++kindSkillTally.casts;
  setRhythm(p, r.factor, building);
  state.rhythm.add(p);
  if (building)
    for (const q of town.folk)
      if (q !== p && isTreeBorn(q) && q.health > 0 && (q.activity === Activity.Building || q.activity === Activity.Roadwork) &&
        distance(q.position, p.position) <= kindSkillRules.builder.crew) {
        setRhythm(q, kindSkillRules.builder.crewFactor, true);
        state.rhythm.add(q);
        cast.touched.push({ ...q.position });
      }
}

/**
 * A ready guard riposte parries a bite on a third-tier sword and answers it at once. Called for every bite on a tree
 * child (`monsterBite` in `town-monsters.ts`); true when the bite was parried.
 */
export function riposte(town: CombatTown, prey: Person, beast: Monster): boolean {
  if (!experiment('kindUpgrades') || !isTreeBorn(prey) || !kindSkillsOf(town, prey).includes('riposte')) return false;
  // A plain blow in hand gives way to the parry; a skill does not.
  if ((prey.swing?.skill && swinging(prey, town.time)) || prey.health <= 0) return false;
  const state = stateOf(town);
  if (town.time < readyAt(state, town, prey, 'riposte')) return false;
  const r = kindSkillRules.riposte;
  setReady(state, prey, 'riposte', town.time + r.every * drillWait(town, prey));
  const to = toward(prey.position, beast.position, r.reach);
  // The answer lands at the swing's contact (`landKindSkill`).
  record(town, state, prey, 'riposte', r.wind, r.length, prey.position, to).foe = beast.id;
  return true;
}

/** Each tick: merged units cast what is ready, the travelling move, and arrows, flames and falls land. */
export function castKindSkills(town: CombatTown): void {
  const state = states.get(town);
  if (!experiment('kindUpgrades')) {
    if (state) {
      for (const p of state.rhythm) setRhythm(p, 1, false);
      state.rhythm.clear();
      // A leaping strike (`leap-opener.ts`) is no merged skill: it still flies.
      while (state.casts.length && town.time - state.casts[0].start > kindSkillRules.kept) state.casts.shift();
      if (travel(town, state)) unitsMoved(town);
    }
    return;
  }
  const s = stateOf(town);
  while (s.casts.length && town.time - s.casts[0].start > kindSkillRules.kept) s.casts.shift();
  if (s.rhythm.size)
    for (const p of s.rhythm) {
      const cast = s.playing.get(p.id);
      if (!cast || town.time >= cast.end) {
        const crew = [...s.playing.values()].some((c) => c.skill === 'builder' && town.time < c.end && distance(c.from, p.position) <= kindSkillRules.builder.crew + 0.5);
        if (!crew) {
          setRhythm(p, 1, false);
          s.rhythm.delete(p);
        }
      }
    }
  if (travel(town, s)) unitsMoved(town);
  landPending(town, s);
  const called = town.band.called;
  for (const p of town.folk) {
    // Below the second tier only a mage has skills: the common spells.
    if ((p.level < 2 && p.calling !== Calling.Mage) || !isTreeBorn(p) || p.health <= 0 || p.inside || p.downedAt >= 0 || p.faction !== town.controlFaction) continue;
    const skills = kindSkillsOf(town, p);
    if (!skills.length) continue;
    if (skills[0] === 'timber') {
      rhythm(town, s, p, skills);
      continue;
    }
    if (p.activity === Activity.Fighting) kindSkillTally.fighting += 1 / 60;
    if (!skills.some((skill) => skill !== 'riposte' && town.time >= readyAt(s, town, p, skill))) continue;
    if (swinging(p, town.time) || activeWorkStroke(p, town.time)) {
      blocked('swinging');
      continue;
    }
    if (town.time < p.ready) {
      blocked('between blows');
      continue;
    }
    // A follower casts only in a fight, never while it goes with Odin; one at the base also when a foe comes near it.
    if (p.activity !== Activity.Fighting && (town.band.has(p.id) || p.moving())) {
      blocked('not fighting');
      continue;
    }
    if (called.length && called.includes(p.id)) {
      blocked('called');
      continue;
    }
    // The higher tier's skill first: it is the rarer and the stronger.
    for (let i = skills.length - 1; i >= 0; --i) {
      const skill = skills[i];
      if (skill === 'riposte' || town.time < readyAt(s, town, p, skill)) continue;
      const why = begin(town, s, p, skill);
      if (why === null) {
        setReady(s, p, skill, town.time + kindSkillRules[skill as 'charge'].every * drillWait(town, p));
        break;
      }
      blocked(`${skill}: ${why}`);
      // Nothing for it now: it looks again in a moment rather than every tick.
      setReady(s, p, skill, town.time + 0.25);
    }
  }
}
