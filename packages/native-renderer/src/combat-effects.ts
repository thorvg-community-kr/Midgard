// Flat painterly contact effects: one per swing by weapon, blocks, kills and the dens' and guardians'
// moments. A crowd keeps the most important effects and drops the least important first.
import { distance, project, unproject, type Point } from '../../engine/src/geometry';
import { CombatCue, MonsterRank, type CombatEvent } from '../../engine/src/combat-events';
import type { Hit, Monster } from '../../engine/src/person';
import { combatItem } from '../../engine/src/equipment';
import { StrikeKind, strikeOf } from '../../engine/src/strike-kind';
import type { Town } from '../../engine/src/town';
import { SceneNode, type Rgb } from './paint';
import { lit } from '../../content/src/midgard-palette';
import { burstAt, burstOver } from './particles/particle-emitters';
import { ParticleTier, Priority, type Range, type Recipe } from './particles/particle-recipe';
import { recipes } from './particles/particle-recipes';
import { toneOf } from './particles/particle-tones';
import {
  appendBlade,
  appendChevron,
  appendStar,
  appendStreak,
  combatLayers,
  cuesOf,
  dust,
  ease,
  extentOf,
  flat,
  inTier,
  groundRadii,
  isPrimary,
  isSpray,
  jitter,
  chevrons,
  onView,
  piece,
  posePiece,
  shards,
  strikeOfHit,
  swingsOf,
  struckCreature,
  tone,
  unit,
  type Look,
  type Piece,
  type Spray,
} from './combat-paint';
import { monsterHeight } from './monster-rank-look';
import { cleave, crush, pierce, splash, type Offset } from './strike-effects';
import { denCollapse, killBurst, thoughtDeath } from './swarm-effects';
import { leaveRemains } from './thought-remains';
import { killFling, killingBlow } from './kill-fling';
import type { Sprite, WorldRendererState } from './world-renderer-state';
import { boxAt, DepthSlot, inFront, Tier, type Extent } from './combat-depth';
import { crowdBlow, smearRules, wallHit } from './crowd-blows';
import { impactRules } from './hit-response';
import { isOdinSkillHit } from './odin-skill-fx';
import { odinOf } from '../../engine/src/odin-identity';
import { treeBornGame } from '../../engine/src/sprouts';

export enum EffectKind {
  Slash,
  Streak,
  Block,
  /** A guardian's own sprite breaking up. */
  Kill,
  LevelUp,
  Cleave,
  Crush,
  Pierce,
  Splash,
  /** Any other monster's fall: a small ground burst; the rig animates the body. */
  Fall,
  DenCollapse,
}
/** What a crowd keeps first (higher) and drops first (lower). */
const importanceOf: Record<EffectKind, number> = {
  [EffectKind.Slash]: 2,
  [EffectKind.Streak]: 2,
  [EffectKind.Block]: 3,
  [EffectKind.Kill]: 8,
  [EffectKind.LevelUp]: 6,
  [EffectKind.Cleave]: 3,
  [EffectKind.Crush]: 3,
  [EffectKind.Pierce]: 3,
  [EffectKind.Splash]: 3,
  [EffectKind.Fall]: 1,
  [EffectKind.DenCollapse]: 9,
};
export interface Effect {
  kind: EffectKind;
  at: number;
  importance: number;
  /** Ground point the effect hangs from, and how far above it. */
  anchor: Point;
  lift: number;
  /** Resident it follows, or -1. */
  follow: number;
  /** The figure a body shape landed on, which it sorts just in front of; the anchor when unset. */
  bodyAt?: Point;
  /** Its shapes by where they are drawn. */
  parts: EffectPart[];
  pieces: Piece[];
  life: number;
  /** A slain guardian's own sprite, breaking up in its row. */
  remains?: { sprite: Sprite; matrix: readonly number[] };
}
export interface EffectPart {
  tier: Tier;
  node: SceneNode;
  pieces: Piece[];
  /** Screen offset of a standing part's ground point from the effect's. */
  foot?: { x: number; y: number };
  /** Set for standing and body parts: the node sorted with the world. */
  slot?: DepthSlot;
  extent: Extent;
}
/** Where an effect's shapes go unless a shape says otherwise. */
const tierOf: Record<EffectKind, Tier> = {
  [EffectKind.Slash]: Tier.Body,
  [EffectKind.Streak]: Tier.Body,
  [EffectKind.Block]: Tier.Body,
  [EffectKind.Kill]: Tier.Standing,
  [EffectKind.LevelUp]: Tier.Body,
  [EffectKind.Cleave]: Tier.Body,
  [EffectKind.Crush]: Tier.Body,
  [EffectKind.Pierce]: Tier.Body,
  [EffectKind.Splash]: Tier.Body,
  [EffectKind.Fall]: Tier.Standing,
  [EffectKind.DenCollapse]: Tier.Standing,
};
interface EffectState {
  town: Town;
  nextHit: bigint;
  nextCue: bigint;
  effects: Effect[];
  pieces: number;
  /** Parts sorted with the world right now; each one costs the world's order a member. */
  sorted: number;
  /** Ranks seen last frame, so a death can still be told apart after the monster is gone. */
  ranks: Map<number, MonsterRank>;
  /** Names depth keys uniquely. */
  serial: number;
  /** A fight between crowds: Odin's id where his people are tree children, else -1. Told once a frame. */
  crowdOdin: number;
  /** When Odin's last gold leaves rose: several levels at once (a boss's fall) raise them once. */
  leavesAt: number;
}
/** What Odin's own blows weigh above anything of the crowd, so his effects are the last to give way. */
const odinBonus = 6;
export const maxEffects = 40;
/** Live pieces across every effect; a crowd's blows give way before this is passed. */
export const maxPieces = 480;
/** Effect parts in the world's depth order at once; the least important effects give way first. */
export const maxSorted = 40;
/** Sorted parts join and leave the world's order on this beat, so a busy fight re-sorts it at most this often. */
const sortTick = 1 / 30;
const onTick = (t: number) => Math.ceil(t / sortTick - 1e-6) * sortTick;
const leanPieces = 6;
/** Seconds within which Odin's further levels raise no more leaves: a burst of levels reads as one. */
const levelLeavesGap = 2.5;
const states = new WeakMap<WorldRendererState, EffectState>();

/** The rank a monster had when last seen, so its death can still be told after it is gone. */
export const fallenRank = (s: WorldRendererState, id: number): MonsterRank | undefined => states.get(s)?.ranks.get(id);
export function combatEffectsOf(s: WorldRendererState): readonly Effect[] {
  return states.get(s)?.effects ?? [];
}
function stateOf(s: WorldRendererState, town: Town): EffectState {
  let state = states.get(s);
  if (!state || state.town !== town) {
    if (state) for (const effect of state.effects) retire(s, effect);
    state = {
      town,
      nextHit: 0n,
      nextCue: 0n,
      effects: [],
      pieces: 0,
      sorted: 0,
      ranks: new Map(),
      serial: 0,
      crowdOdin: -1,
      leavesAt: -Infinity,
    };
    states.set(s, state);
  }
  return state;
}
function retire(s: WorldRendererState, effect: Effect): void {
  for (const part of effect.parts)
    if (part.slot) part.slot.detach();
    else (part.tier === Tier.Ground ? s.combatGround : combatLayers(s).effects).remove(part.node);
  if (effect.remains) s.rows[effect.remains.sprite.row]?.remove(effect.remains.sprite.paint);
}
const sortedIn = (effect: Effect) => effect.parts.reduce((n, part) => n + (part.slot ? 1 : 0), 0);
/** Whether an effect this important would be kept, so a crowd does not build pieces only to drop them. */
function admits(state: EffectState, importance: number): boolean {
  return (
    (state.effects.length < maxEffects && state.pieces < maxPieces && state.sorted < maxSorted) ||
    state.effects.some((e) => e.importance <= importance)
  );
}
function evictOne(s: WorldRendererState, state: EffectState): void {
  let worst = 0;
  for (let i = 1; i < state.effects.length; i++)
    if (state.effects[i].importance < state.effects[worst].importance) worst = i;
  const [gone] = state.effects.splice(worst, 1);
  state.pieces -= gone.pieces.length;
  state.sorted -= sortedIn(gone);
  retire(s, gone);
}
function add(
  s: WorldRendererState,
  state: EffectState,
  kind: EffectKind,
  at: number,
  anchor: Point,
  lift: number,
  look: Look,
  follow = -1,
  bonus = 0,
  bodyAt?: Point,
): Effect | null {
  const importance = importanceOf[kind] + bonus;
  if (!look.length || !admits(state, importance)) return null;
  let pieces = look.filter((p): p is Piece => !isSpray(p));
  const sprays = look.filter(isSpray);
  if (sprays.length) spray(s, state, kind, at, anchor, lift, sprays, follow, importance, bodyAt);
  // A busy fight keeps only an ordinary blow's main masses, which every builder lists first.
  if (importance <= 4 && state.pieces > maxPieces * 0.4) pieces = pieces.slice(0, leanPieces);
  // One node per tier, and per ground point for standing shapes, so pieces sharing a spot sort together.
  const parts = new Map<string, EffectPart>(),
    id = state.serial++,
    pale = nightLift(state.town);
  for (const p of pieces) {
    if (pale > 0 && p.tier !== Tier.Overhead && p.node.color) {
      // Under the land's light: at night an effect pales toward its lightest tone so it still reads.
      const [r, g, b, a] = p.node.color,
        [pr, pg, pb] = tone.peach;
      p.node.fill(r + (pr - r) * pale, g + (pg - g) * pale, b + (pb - b) * pale, a);
    }
    const tier = p.tier ?? tierOf[kind],
      foot = tier === Tier.Standing ? p.foot : undefined,
      key = foot ? `${tier}:${Math.round(foot.x)},${Math.round(foot.y)}` : `${tier}`;
    let part = parts.get(key);
    if (!part) {
      const slot = tier === Tier.Standing || tier === Tier.Body ? new DepthSlot(`fx:${id}:${key}`) : undefined;
      part = { tier, node: slot?.node ?? new SceneNode(), slot, pieces: [], foot, extent: extentOf([]) };
      parts.set(key, part);
    }
    part.pieces.push(p);
    p.node.opacity(0);
    part.node.add(p.node);
  }
  let life = 0;
  for (const p of pieces) life = Math.max(life, p.delay + p.life);
  // An effect of particles alone is kept as long as they fly, so a slain guardian's body can break up meanwhile.
  for (const p of sprays) life = Math.max(life, sprayLife(p));
  const effect: Effect = {
    kind,
    at,
    importance,
    anchor: { ...anchor },
    lift,
    follow,
    bodyAt: bodyAt && { ...bodyAt },
    parts: [...parts.values()],
    pieces,
    life,
  };
  for (const part of effect.parts) {
    part.extent = extentOf(part.pieces);
    part.node.opacity(0);
    if (!part.slot) (part.tier === Tier.Ground ? s.combatGround : combatLayers(s).effects).add(part.node);
  }
  state.effects.push(effect);
  state.pieces += pieces.length;
  state.sorted += sortedIn(effect);
  while (
    state.effects.length > 1 &&
    (state.effects.length > maxEffects || state.pieces > maxPieces || state.sorted > maxSorted)
  )
    evictOne(s, state);
  return state.effects.includes(effect) ? effect : null;
}
/** About how long a spray's particles fly. */
function sprayLife(p: Spray): number {
  const r = { ...recipes[p.recipe], ...p.change } as Recipe,
    most = (v: Range | undefined) => (v === undefined ? 0 : typeof v === 'number' ? v : v[1]);
  return (p.delay ?? 0) + most(r.delay) + (r.stagger ?? 0) * r.count + most(r.life);
}
/** What a crowd keeps of an effect's particles: its own moments and Odin's above any blow. */
const priorityOf = (importance: number): Priority =>
  importance >= odinBonus + 2 ? Priority.Odin : importance >= 5 ? Priority.Moment : Priority.Blow;
const particleTier = (tier: Tier): ParticleTier =>
  tier === Tier.Ground ? ParticleTier.Ground : tier === Tier.Overhead ? ParticleTier.Overhead : ParticleTier.Standing;
/** Starts an effect's particles at its point: each spray where it stands, by the effect's own tier unless it says. */
function spray(
  s: WorldRendererState,
  state: EffectState,
  kind: EffectKind,
  at: number,
  anchor: Point,
  lift: number,
  sprays: readonly Spray[],
  follow: number,
  importance: number,
  bodyAt?: Point,
): void {
  const town = state.town,
    base = project(anchor.x, anchor.y),
    priority = priorityOf(importance);
  for (const p of sprays) {
    const tier = p.tier ?? tierOf[kind],
      foot = tier === Tier.Standing && p.foot ? unproject(base.x + p.foot.x, base.y + p.foot.y) : tier === Tier.Body && bodyAt ? inFront(bodyAt) : anchor,
      footPx = project(foot.x, foot.y),
      kept = particleTier(tier);
    burstAt(s, town, p.recipe, {
      foot,
      dx: base.x + p.x - footPx.x,
      dy: base.y - lift + p.y - footPx.y,
      angle: p.angle,
      seed: p.seed,
      at: at + (p.delay ?? 0),
      tones: p.tones?.map((rgb) => toneOf(rgb)),
      change: recipes[p.recipe].tier === kept ? p.change : { ...p.change, tier: kept },
      follow,
      priority,
    });
  }
}
const screenAngle = (from: Point, to: Point) => {
  const a = project(from.x, from.y),
    b = project(to.x, to.y);
  return Math.atan2(b.y - a.y, b.x - a.x || 1e-6);
};
const offset = (from: Point, to: Point): Offset => {
  const a = project(from.x, from.y),
    b = project(to.x, to.y);
  return { x: b.x - a.x, y: b.y - a.y };
};
function bodyHeight(s: WorldRendererState, town: Town, foe: Monster | undefined, onPerson: boolean): number {
  if (onPerson) return 12;
  return foe ? monsterHeight(town, foe, s) * 0.5 : 9;
}

function slash(seed: number, angle: number, crit: boolean): Look {
  // A diagonal cut across the line of the blow, leaning one way or the other.
  const across = angle + Math.PI / 2 + (seed % 2 ? 0.7 : -0.7) + (jitter(seed, 7) - 0.5) * 0.5,
    big = crit ? 1.45 : 1,
    drift = { vx: Math.cos(angle) * 3, vy: Math.sin(angle) * 3 };
  return [
    piece(appendBlade(flat(tone.ink), 16, 2.6, 0.28), {
      angle: across,
      size: big,
      life: 0.28,
      end: 0.7,
      thin: 0.15,
      ...drift,
    }),
    piece(appendBlade(flat(tone.peach), 13, 1.6, 0.28), {
      x: -Math.sin(across) * 1.2,
      y: Math.cos(across) * -1.2,
      angle: across,
      size: big,
      delay: 0.015,
      life: 0.26,
      end: 0.75,
      thin: 0.1,
      ...drift,
    }),
    ...shards(
      seed,
      crit ? 7 : 3,
      angle,
      crit ? 2.4 : 1.4,
      crit ? 17 : 11,
      crit ? [tone.ochre, tone.peach, tone.rust] : [tone.ochre, tone.sand],
    ),
  ];
}
function fistImpact(seed: number, angle: number, crit: boolean): Look {
  const size = crit ? 1.3 : 1;
  return [
    piece(appendStar(flat(tone.ink), 4.6, 5, seed, 0.42), { angle, size, life: 0.16, end: 0.12 }),
    piece(appendStar(flat(tone.peach), 3.5, 5, seed, 0.42), { x: -0.35, y: -0.55, angle, size, life: 0.13, end: 0.16 }),
    ...shards(seed, crit ? 4 : 2, angle, 1.15, crit ? 11 : 8, [tone.ochre, tone.sand]),
  ];
}
function streak(seed: number, length: number, aimed: boolean, tint: Rgb): Look {
  const width = aimed ? 3.6 : 2.2;
  // Drawn back from the target, so it collapses into the point of impact.
  return [
    piece(appendStreak(flat(tone.ink), length, width * 1.5), {
      life: aimed ? 0.3 : 0.17,
      end: 0.15,
      thin: 0.4,
    }),
    piece(appendStreak(flat(aimed ? tone.teal : tint), length * 0.92, width), {
      life: aimed ? 0.28 : 0.15,
      end: 0.15,
      thin: 0.3,
    }),
    { recipe: 'dust-light', seed, x: 0, y: 0, tones: [tone.sand], delay: 0.05, change: { speed: 4, life: 0.4, end: 1.5, size: 4.5, delay: 0 } },
    ...shards(seed, aimed ? 5 : 2, 0, Math.PI * 2, aimed ? 12 : 7, [tone.sand, tone.ochre]),
  ];
}
function block(seed: number, angle: number): Look {
  // The chevron points back at the attacker.
  const facing = angle + Math.PI + Math.PI / 2;
  return [
    piece(appendChevron(flat(tone.ink), 12, 7, 3.2), { angle: facing, life: 0.36, end: 0.8 }),
    piece(appendChevron(flat(tone.sand), 10, 5.6, 2.2), { angle: facing, life: 0.34, end: 0.8, delay: 0.01 }),
    ...shards(seed, 2, angle + Math.PI, 2.6, 9, [tone.sand]),
  ];
}
/** A guardian's body breaking apart, `height` pixels tall: dark shards with ochre among them. */
function breakup(seed: number, height: number): Look {
  return [{ recipe: 'breakup', seed, x: 0, y: -height * 0.55, change: { scatter: [5, height * 0.3] } }];
}
/** The struck point nearest the viewer: a sweep over several enemies sorts in front of that one. */
const nearest = (swing: readonly Hit[]): Point =>
  swing.reduce((best, h) => (h.to.x + h.to.y > best.x + best.y ? h.to : best), swing[0].to);
/** How far night pales an effect's colours, 0 by day. */
const nightLift = (town: Town) => 0.45 * (town.climate?.().night ?? 0);
const swarm = (rank: MonsterRank | undefined) => rank === MonsterRank.Swarmer || rank === MonsterRank.Spitter;

/** One effect per swing: its weapon's shape across every enemy it caught. */
function onSwing(s: WorldRendererState, state: EffectState, swing: Hit[], monsters: readonly Monster[]): void {
  const town = state.town,
    first = swing.find(isPrimary) ?? swing[0],
    rest = swing.filter((h) => h !== first),
    seed = Number(first.serial % 100000n),
    angle = screenAngle(first.from, first.to),
    foe = first.onPerson ? undefined : struckCreature(first, monsters),
    lift = bodyHeight(s, town, foe, first.onPerson),
    crit = swing.some((h) => h.crit),
    own = state.crowdOdin >= 0 && (first.onPerson ? first.person : (first.attacker ?? first.person)) === state.crowdOdin,
    // Crits and blows on a resident matter more; a swarmer's blows matter least.
    bonus = (crit ? 2 : 0) - (swarm(foe?.rank) ? 1 : 0) + (own ? odinBonus : 0);
  if (first.onPerson && first.person < 0) return swing.forEach((hit) => wallHit(s, town, hit));
  if (!onView(s, first.to)) return;
  if (state.crowdOdin >= 0) {
    // Among tree children only Odin's own blows are drawn large; the crowd's are chips, and the spear has its own picture.
    if (!own) return swing.forEach((hit) => crowdBlow(s, town, hit, monsters));
    // The other enemies Odin's thrust ran through read as the crowd's hits; the first is his own picture.
    // His thrust's own smear and hit are the crowd's, drawn larger (`smear` in `crowd-blows.ts`).
    const strike = first.strike ?? StrikeKind.Single,
      thrust = !first.ranged && (strike === StrikeKind.Single || strike === StrikeKind.Pierce);
    if (!first.onPerson) for (const hit of thrust ? swing : rest) crowdBlow(s, town, hit, monsters);
    if (!first.onPerson && first.strike === StrikeKind.Pierce) return;
  }
  if (first.blocked) {
    add(s, state, EffectKind.Block, first.at, first.to, lift, block(seed, angle), -1, bonus);
    return;
  }
  if (first.onPerson) return;
  const by = first.attacker ?? first.person;
  if (!admits(state, importanceOf[EffectKind.Cleave] + bonus)) return;
  switch (strikeOfHit(first)) {
    case StrikeKind.Cleave: {
      const targets = [first, ...rest].map((h) => {
        const o = offset(h.from, h.to);
        return { x: o.x, y: o.y - (bodyHeight(s, town, struckCreature(h, monsters), false) - 8) };
      });
      add(s, state, EffectKind.Cleave, first.at, first.from, 8, cleave(seed, targets, crit), -1, bonus, nearest(swing));
      return;
    }
    case StrikeKind.Crush:
      add(s, state, EffectKind.Crush, first.at, first.to, lift, crush(seed, lift, crit, s.reducedMotion), -1, bonus);
      return;
    case StrikeKind.Pierce: {
      let last = first;
      for (const h of rest) if (distance(h.to, first.from) > distance(last.to, first.from)) last = h;
      const path = [first.from, ...[first, ...rest].map((h) => h.to)].map((p) => offset(last.to, p));
      add(s, state, EffectKind.Pierce, first.at, last.to, lift, pierce(seed, path, crit), -1, bonus, nearest(swing));
      return;
    }
    case StrikeKind.Splash:
      add(
        s,
        state,
        EffectKind.Splash,
        first.at,
        first.to,
        lift,
        splash(seed, offset(first.to, first.from), lift, groundRadii(strikeOf('staff').reach), crit),
        -1,
        bonus,
      );
      return;
  }
  if (first.ranged) {
    const from = project(first.from.x, first.from.y),
      to = project(first.to.x, first.to.y),
      length = Math.min(120, Math.hypot(to.x - from.x, to.y - from.y) - 4);
    const effect = add(
      s,
      state,
      EffectKind.Streak,
      first.at,
      first.to,
      lift,
      streak(seed, Math.max(6, length), crit, tone.peach),
      -1,
      bonus,
    );
    // The streak and its dark companion lie along the flight; puffs and shards stay upright.
    if (effect) for (const p of effect.pieces.slice(0, 2)) p.angle = angle;
    return;
  }
  const striker = town.person(by);
  const contact = striker && !combatItem(striker) ? fistImpact : slash;
  add(s, state, EffectKind.Slash, first.at, first.to, lift, contact(seed, angle, crit), -1, bonus);
}

function onCue(s: WorldRendererState, state: EffectState, event: CombatEvent): void {
  const seed = Number(event.serial % 100000n);
  switch (event.cue) {
    case CombatCue.LevelUp:
      // Odin's level: gold leaves rise about him.
      if (event.person !== state.crowdOdin || Math.abs(event.at - state.leavesAt) < levelLeavesGap) break;
      state.leavesAt = event.at;
      add(s, state, EffectKind.LevelUp, event.at, event.position, 14, [
        ...inTier(Tier.Overhead, chevrons(lit('bronze'), 2)),
        { recipe: 'level-leaf', seed, x: 0, y: 6 },
      ], event.person);
      break;
    case CombatCue.SproutHeal:
      // A healer's mend: small leaves rise off the one mended (`sprout-healing.ts`).
      burstAt(s, state.town, 'mend-leaf', { foot: event.position, lift: event.person === state.crowdOdin ? 21 : 9, seed, at: event.at });
      break;
    case CombatCue.SkaldSong:
      // A skald's song: notes rise about it, and one off a few of those it heartened (`skald-song.ts`).
      burstAt(s, state.town, 'song-note', { foot: event.position, lift: 12, seed, at: event.at });
      burstOver(s, state.town, 'heart-note', event.position, event.radius * 0.6, Math.min(6, event.amount), { lift: 10, seed, at: event.at + 0.1 });
      break;
    case CombatCue.Kill: {
      const rank = state.ranks.get(event.creature);
      // A guardian breaks up its own sprite (releaseBeast); a den has its own collapse; animals fall quietly.
      if (rank === undefined || rank === MonsterRank.Guardian || rank === MonsterRank.Den) break;
      // In a fight between crowds a monster's end breaks its body and leaves a mark on the ground.
      const height = Math.max(8, deadHeight(s, state.town, event.creature)),
        // Thrown by a heavy blow, it breaks where it lands (`kill-fling.ts`, the body drawn by `world-people.ts`).
        fling = s.reducedMotion ? null : killFling(state.town, event, rank),
        at = fling ? fling.lands : event.at,
        where = fling ? fling.landing : event.position,
        look = state.crowdOdin >= 0 ? thoughtDeath(seed, height, false, !!fling) : killBurst(seed);
      add(s, state, EffectKind.Fall, at, where, 0, look, -1, swarm(rank) ? 0 : 1);
      if (state.crowdOdin >= 0) leaveRemains(s, state.town, event.creature, where, event.person, seed, at, height);
      break;
    }
    case CombatCue.DenDestroyed:
      add(s, state, EffectKind.DenCollapse, event.at, event.position, 0, denCollapse(seed));
      break;
  }
}

/** The height of a monster that has just ended, from its last drawing if it is gone from the town. */
function deadHeight(s: WorldRendererState, town: Town, id: number): number {
  const beast = town.creature?.(id);
  if (beast) return monsterHeight(town, beast, s);
  const sprite = s.beasts?.get(id);
  return sprite ? 18 * Math.abs(sprite.paint.matrix[4]) : 12;
}
/** Takes over a slain guardian's sprite so it breaks apart instead of vanishing (the rig plays every other
 * monster's fall). */
export function releaseBeast(s: WorldRendererState, town: Town, id: number, sprite: Sprite): boolean {
  if (s.sceneView || sprite.row < 0 || !sprite.paint.alpha) return false;
  const state = stateOf(s, town),
    now = town.clock(),
    rank = state.ranks.get(id),
    kill = cuesOf(town).find((e) => e.cue === CombatCue.Kill && e.creature === id && now - e.at < 1 && now >= e.at);
  if (!kill || rank !== MonsterRank.Guardian) return false;
  if (state.effects.some((e) => e.remains?.sprite === sprite)) return false;
  const matrix = sprite.paint.matrix,
    height = 18 * Math.abs(matrix[4]),
    seed = Number((kill.serial + BigInt(id)) % 100000n),
    effect = add(s, state, EffectKind.Kill, now, kill.position, 0,
      state.crowdOdin >= 0 ? thoughtDeath(seed, height, true) : [...breakup(seed, height), ...dust(seed, 8 * Math.abs(matrix[0]))]);
  if (!effect) return false;
  if (state.crowdOdin >= 0) leaveRemains(s, town, id, kill.position, kill.person, seed, kill.at, height, true);
  effect.remains = { sprite, matrix: [...matrix] };
  return true;
}

/** Consumes new cues and blows, then poses every live effect. */
export function updateCombatEffects(s: WorldRendererState, town: Town): void {
  const state = stateOf(s, town),
    now = town.clock(),
    monsters = town.monsters();
  state.crowdOdin = treeBornGame(town) ? (odinOf(town)?.id ?? -1) : -1;
  impactRules.crowd = state.crowdOdin >= 0 && s.view.zoom < smearRules.crowdZoom;
  for (const m of monsters) state.ranks.set(m.id, m.rank);
  if (state.ranks.size > monsters.length + 256) {
    const live = new Set(monsters.map((m) => m.id));
    for (const id of state.ranks.keys()) if (!live.has(id)) state.ranks.delete(id);
  }
  for (const event of cuesOf(town)) {
    if (event.serial < state.nextCue) continue;
    state.nextCue = event.serial + 1n;
    if (now - event.at > 0.6 || !onView(s, event.position, 160)) continue;
    onCue(s, state, event);
  }
  const fresh: Hit[] = [];
  for (const hit of town.hits()) {
    if (hit.serial < state.nextHit) continue;
    state.nextHit = hit.serial + 1n;
    if (now - hit.at > 0.3) continue;
    if (!isOdinSkillHit(hit, state.crowdOdin)) fresh.push(hit);
    // The ravens' feathers and the wolves' bites read as the crowd's chips.
    else crowdBlow(s, town, hit, monsters);
  }
  for (const swing of swingsOf(fresh)) onSwing(s, state, swing, monsters);
  const visible = (at: Point) => s.currentVisibility.sample(at) >= 119;
  state.effects = state.effects.filter((effect) => {
    const age = now - effect.at;
    if (now >= onTick(effect.at + effect.life) || age < -2) {
      state.pieces -= effect.pieces.length;
      state.sorted -= sortedIn(effect);
      retire(s, effect);
      return false;
    }
    const follow = effect.follow >= 0 ? town.person(effect.follow)?.position : undefined;
    if (follow) {
      if (effect.bodyAt) effect.bodyAt = { x: effect.bodyAt.x + follow.x - effect.anchor.x, y: effect.bodyAt.y + follow.y - effect.anchor.y };
      effect.anchor = { ...follow };
    }
    const at = project(effect.anchor.x, effect.anchor.y),
      top = at.y - effect.lift,
      // Fog hides an effect as it hides units.
      shown = now >= onTick(effect.at) && visible(effect.anchor);
    if (age >= 0) for (const p of effect.pieces) posePiece(p, age);
    for (const part of effect.parts) {
      part.node.translate(at.x, top);
      // A sorted part stays in the world's order for the whole effect: joining or leaving it re-sorts and
      // refills the world, so it is done once each, on a shared tick.
      part.node.opacity(shown && (part.slot || part.pieces.some((p) => p.node.alpha > 0)) ? 255 : 0);
      if (!part.slot) continue;
      const ground =
        part.tier === Tier.Body
          ? inFront(effect.bodyAt ?? effect.anchor)
          : part.foot
            ? unproject(at.x + part.foot.x, at.y + part.foot.y)
            : effect.anchor;
      part.slot.place(s, ground, boxAt(at.x, top, part.extent));
    }
    if (effect.remains) {
      // A short squash, then the body sinks and thins out while its pieces fly.
      const m = effect.remains.matrix,
        squash = age < 0.07 ? ease.out(age / 0.07) : 1 - ease.in(unit((age - 0.07) / 0.3)),
        sx = age < 0.07 ? 1 + 0.08 * squash : 1 + 0.15 * (1 - squash),
        sy = age < 0.07 ? 1 - 0.08 * squash : 0.3 + 0.62 * squash;
      effect.remains.sprite.paint.transform([m[0] * sx, 0, m[2], 0, m[4] * sy, m[5], 0, 0, 1]);
      effect.remains.sprite.paint.opacity(Math.round(255 * (age < 0.07 ? 1 : squash)));
      if (age > 0.4) {
        s.rows[effect.remains.sprite.row]?.remove(effect.remains.sprite.paint);
        effect.remains = undefined;
      }
    }
    return true;
  });
}

/**
 * The trauma each big moment adds to the view (0 to 1): a guardian roused, a guardian or a den falling, and a boss's
 * heavy strikes landing (the user, 2026-12-02: "when there is a shockwave → shake the screen"), the heavier the more and
 * the nearer Odin the more. Ordinary blows, kills and a boss's light patterns never shake.
 */
export const traumaRules = {
  [CombatCue.SiegeHorde]: 0.6,
  [CombatCue.DenDestroyed]: 0.8,
  guardianFalls: 1,
  /** A kick when Odin's own blow fells two or more at once, or fells with a crit: small, gone in a quarter second. */
  odinKill: 0.42,
  /** A boss's own slam (a slam event with its creature). */
  slam: 0.8,
  /** Surtr's line burning or a swarm called out of the ground (a slam event with neither creature nor pattern). */
  line: 0.45,
  /** A giant's war cry (`giant-cry.ts`): a brute's small, a boss's more. */
  cry: 0.35,
  bossCry: 0.55,
  /** A boss's patterns by name (`boss:<name>`); one not named here does not shake. */
  patterns: {
    eruption: 1, shockwave: 0.75, hammer: 0.75, pillars: 0.7, boulder: 0.7, throw: 0.65, charge: 0.6, lunge: 0.4, treebreak: 0.6,
    treethrow: 0.55, sweep: 0.55, axe: 0.5, rain: 0.5, treeswing: 0.45, storm: 0.45,
  } as Readonly<Record<string, number>>,
  /** Full within `near` tiles of Odin, thinning to `far` of it at `farthest` tiles and beyond. */
  near: 3,
  farthest: 12,
  far: 0.35,
  /** Trauma lost a second. */
  decay: 1.5,
  /** Pixels of the strongest shake (trauma 1); the shake is trauma squared. */
  most: 6,
} as const;
/** How much a boss's strike shakes the view: its weight, less the farther it lands from Odin. */
function strikeTrauma(town: Town, event: CombatEvent): number {
  const r = traumaRules,
    weight = event.text.startsWith('boss:')
      ? (r.patterns[event.text.slice(5)] ?? 0)
      : event.creature >= 0
        ? r.slam
        : r.line;
  return weight ? nearOdin(town, event, weight) : 0;
}
/** `weight`, less the farther `event` is from Odin. */
function nearOdin(town: Town, event: CombatEvent, weight: number): number {
  const r = traumaRules, odin = odinOf(town);
  if (!odin) return weight;
  const d = distance(odin.position, event.position),
    t = Math.min(1, Math.max(0, (d - r.near) / (r.farthest - r.near)));
  return weight * (1 - t * (1 - r.far));
}
/** Whether Odin's blow that made `kill` felled several at once or was a crit. */
function odinFells(town: Town, cues: readonly CombatEvent[], kill: CombatEvent): boolean {
  let fell = 0;
  for (const e of cues) if (e.cue === CombatCue.Kill && e.person === kill.person && Math.abs(e.at - kill.at) < 0.02) ++fell;
  return fell >= 2 || !!killingBlow(town, kill)?.crit;
}
/** The view's shake now, from the biggest recent moment; none with reduced motion. */
export function worldShake(s: WorldRendererState, town: Town): Point {
  const trauma = viewTrauma(s, town),
    now = town.clock();
  if (trauma <= 0) return { x: 0, y: 0 };
  const k = trauma * trauma * traumaRules.most;
  return { x: Math.sin(now * 95) * Math.sin(now * 13 + 1) * k, y: Math.cos(now * 77) * Math.sin(now * 11 + 2) * k * 0.7 };
}
/** The trauma behind the view's shake now (0 to 1); none with reduced motion. The phone's pulse follows it too. */
export function viewTrauma(s: WorldRendererState, town: Town): number {
  if (s.reducedMotion || s.sceneView || s.editorView) return 0;
  const now = town.clock(),
    state = states.get(s),
    ranks = state?.town === town ? state.ranks : undefined;
  let trauma = 0;
  const odin = odinOf(town)?.id ?? -1,
    cues = cuesOf(town);
  for (const event of cues) {
    const age = now - event.at;
    if (age < 0 || age > 1) continue;
    const strength =
      event.cue === CombatCue.Kill
        ? ranks?.get(event.creature) === MonsterRank.Guardian
          ? traumaRules.guardianFalls
          : event.person === odin && odin >= 0 && odinFells(town, cues, event)
            ? traumaRules.odinKill
            : 0
        : event.cue === CombatCue.Slam
          ? strikeTrauma(town, event)
          : event.cue === CombatCue.Telegraph && (event.text === 'cry' || event.text === 'cry:boss')
            ? nearOdin(town, event, event.text === 'cry' ? traumaRules.cry : traumaRules.bossCry)
          : ((traumaRules as unknown as Record<number, number>)[event.cue] ?? 0);
    if (!strength) continue;
    trauma = Math.max(trauma, strength - traumaRules.decay * age);
  }
  return Math.max(0, trauma);
}
