// What a fallen enemy leaves, and Odin drawing it in. The user, 2026-11-30: "it would be good if the corpses stay, and
// after some time those corpses feel absorbed. Not mana pieces being absorbed: the units' traces themselves get
// absorbed right away." So its body breaks, its pieces fall and lie flat beside a low patch of ash with rime on it,
// and a while later those same pieces, in the thought's dark and rime, lift and are pulled into Odin one after another
// in a quick rattle, faster and smaller as they near him, each landing with a tick; nothing is left where they lay.
// Every enemy's remains within Odin's reach are drawn in, whoever felled it (the mana bar still tells the engine's
// mana at the kill). Remains he never comes near lie a while and sink away. In a crowd the remains go in a stream.
// Nothing is saved; a load starts with none. Positions and pieces are `hash01` of the world's seed and the kill.
import { distance, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { experiment } from '../../engine/src/experiments';
import { roundOutlook } from '../../engine/src/raid-rounds';
import { odinOf } from '../../engine/src/odin-identity';
import type { Town } from '../../engine/src/town';
import { odinHeight } from './odin-figure';
import { burstAt } from './particles/particle-emitters';
import { particleBudget } from './particles/particle-budget';
import { recipes } from './particles/particle-recipes';
import { particlesOf } from './particles/particle-system';
import type { WorldRendererState } from './world-renderer-state';

export const remainsRules = {
  /** Shards a kill leaves beside its patch; a guardian's (a boss's, `boss-raids.ts`: a big rattle into Odin); in a crowd
   * view; each further kill of one blow. */
  shards: 3,
  guardian: 16,
  crowdShards: 1,
  blowShards: 1,
  /** More monsters drawn than this, zoomed out, is a crowd view. */
  crowd: 40,
  /** Kills by one striker this close together are one blow (`blow-area.ts`). */
  sameBlow: 0.05,
  /** Seconds the pieces take to fall from the body to where they lie. */
  fall: 0.3,
  /** Seconds they lie before Odin draws them in; sooner, `nearLie`, while he stands within `near` tiles. */
  lie: 2.5,
  near: 2.5,
  nearLie: 0.8,
  /** Tiles from Odin within which remains are drawn in. */
  reach: 7,
  /** Seconds remains lie at most, never drawn in, before they sink away. */
  most: 20,
  /** Remains lying at once, and in a crowd view: past it the oldest is drawn in at once if it can be, else it is gone. */
  cap: 40,
  crowdCap: 20,
  /** Seconds between one remains drawn in and the next, and between its pieces. */
  stream: 0.12,
  rattle: 0.06,
  /** How high a piece's pull bows, as a share of its way; where on Odin it vanishes, as a share of his height. */
  arc: 0.22,
  into: 0.55,
  /** How far the pieces lie from where it fell, in pixels at zoom 1. */
  spread: 7,
  /** With the rounds on (`raid-rounds.ts`; the user, 2026-12-01: "let the corpses stay for the round, and when the round
   * ends they are absorbed into Odin all at once"): remains lie the whole day, at most `roundCap` (the oldest sink past
   * it; each recipe's own cap keeps what is drawn cheap), one shard a kill, and when the day is held they are all drawn
   * into Odin nearest first within `absorb` seconds, never more than `stream` apart. */
  roundCap: 400,
  roundLie: 600,
  absorb: 1.6,
};
interface Piece {
  recipe: 'remains-patch' | 'remains-shard';
  dx: number;
  dy: number;
  seed: number;
}
interface Remains {
  /** With the rounds on, when it is drawn in at the day's end. */
  pullAt?: number;
  at: number;
  foot: Point;
  pieces: Piece[];
  scale: number;
}
interface RemainsState {
  town: Town;
  lying: Remains[];
  /** When the next remains may be drawn in, and each striker's last kill for the one-blow rule. */
  next: number;
  blows: Map<number, number>;
  /** With the rounds on, the last day whose remains were drawn in. */
  absorbed: number;
}
const states = new WeakMap<WorldRendererState, RemainsState>();
function stateOf(s: WorldRendererState, town: Town): RemainsState {
  let state = states.get(s);
  if (!state || state.town !== town) states.set(s, (state = { town, lying: [], next: 0, blows: new Map(), absorbed: 0 }));
  return state;
}
/** Remains lying now, for measurements and tests. */
export const remainsLying = (s: WorldRendererState): number => states.get(s)?.lying.length ?? 0;

/**
 * An enemy has fallen at `foot`, its body `height` pixels tall: its pieces fall from it and lie there. `killer` is who
 * felled it (several kills of one blow leave one shard each after the first), `seed` the kill's own.
 */
export function leaveRemains(s: WorldRendererState, town: Town, foot: Point, killer: number, seed: number, when: number, height: number, guardian = false): void {
  const state = stateOf(s, town),
    crowded = s.view.zoom < particleBudget.wide && s.beasts.size > remainsRules.crowd,
    last = state.blows.get(killer),
    sameBlow = killer >= 0 && last !== undefined && Math.abs(when - last) < remainsRules.sameBlow;
  if (killer >= 0) {
    if (state.blows.size > 256) state.blows.clear();
    state.blows.set(killer, when);
  }
  const rounds = experiment('rounds'),
    shards = guardian ? remainsRules.guardian : sameBlow || rounds ? remainsRules.blowShards : crowded ? remainsRules.crowdShards : remainsRules.shards,
    scale = guardian ? 2.4 : 1,
    world = town.map().seed(),
    pieces: Piece[] = [{ recipe: 'remains-patch', dx: 0, dy: 0, seed: (seed * 8) >>> 0 }];
  for (let k = 0; k < shards; ++k) {
    const a = hash01(world, seed, k, 0x7e3a) * Math.PI * 2,
      r = remainsRules.spread * scale * (0.45 + 0.55 * hash01(world, seed, k, 0x7e3b));
    pieces.push({ recipe: 'remains-shard', dx: Math.cos(a) * r, dy: Math.sin(a) * r * 0.5, seed: (seed * 8 + 1 + k) >>> 0 });
  }
  // With reduced motion nothing flies: the remains lie a while where it fell and shrink away.
  const lie = rounds ? remainsRules.roundLie : s.reducedMotion ? remainsRules.lie : remainsRules.most,
    landed = when + remainsRules.fall;
  let made = 0;
  for (const p of pieces) {
    if (p.recipe === 'remains-shard' && !s.reducedMotion)
      // The piece falls from the body to where it will lie.
      burstAt(s, town, 'remains-fall', {
        foot,
        dy: -height * 0.45,
        angle: Math.atan2(p.dy + height * 0.45, p.dx),
        arc: 6 * scale,
        seed: p.seed,
        at: when,
        change: { speed: Math.hypot(p.dx, p.dy + height * 0.45), size: [1.2 * scale, 1.6 * scale] },
      });
    made += burstAt(s, town, p.recipe, {
      foot,
      dx: p.dx,
      dy: p.dy,
      seed: p.seed,
      at: p.recipe === 'remains-patch' ? when + remainsRules.fall * 0.5 : landed,
      change: { life: lie, ...(p.recipe === 'remains-patch' ? { size: [6.5 * scale, 8 * scale] } : { size: [1.2 * scale, 1.6 * scale] }) },
    });
  }
  // Nothing was born (out of view): nothing lies to be drawn in.
  if (!made || (s.reducedMotion && !rounds)) return;
  state.lying.push({ at: when, foot: { ...foot }, pieces, scale });
}

/** Each frame: remains whose time has come, within Odin's reach, are drawn into him in a stream; old ones sink. */
export function updateRemains(s: WorldRendererState, town: Town): void {
  const state = states.get(s);
  if (!state || state.town !== town || !state.lying.length) return;
  const now = town.clock(),
    odin = odinOf(town),
    rules = remainsRules;
  if (experiment('rounds')) return absorbAtDayEnd(s, town, state, now);
  // Past the cap the oldest goes first: drawn in at once when it can be, else simply gone.
  const cap = s.view.zoom < particleBudget.wide && s.beasts.size > rules.crowd ? rules.crowdCap : rules.cap;
  while (state.lying.length > cap) {
    const old = state.lying.shift()!;
    if (!odin || s.reducedMotion || distance(odin.position, old.foot) > rules.reach || !pull(s, town, old, now)) sink(s, town, old);
  }
  let kept = 0;
  for (const r of state.lying) {
    const age = now - r.at;
    if (age >= rules.most) continue;
    const gap = odin && odin.health > 0 ? distance(odin.position, r.foot) : Infinity,
      due = age >= rules.fall && gap <= rules.reach && (age >= rules.lie || (gap <= rules.near && age >= rules.nearLie));
    if (due && now >= state.next && pull(s, town, r, now)) {
      state.next = now + rules.stream;
      continue;
    }
    state.lying[kept++] = r;
  }
  state.lying.length = kept;
}
/** Draws one remains into Odin: its pieces leave the ground and fly to him; false when he cannot take them. */
function pull(s: WorldRendererState, town: Town, r: Remains, now: number): boolean {
  const odin = odinOf(town);
  if (!odin) return false;
  const system = particlesOf(s, town),
    to = project(odin.position.x, odin.position.y),
    from = project(r.foot.x, r.foot.y),
    end = -odinHeight * remainsRules.into,
    life = recipes['remains-pull'].life;
  r.pieces.forEach((p, k) => {
    system.endSeed(p.seed);
    const sx = from.x - to.x + p.dx,
      sy = from.y - to.y + p.dy,
      way = Math.hypot(sx, end - sy),
      born = now + k * remainsRules.rattle;
    burstAt(s, town, 'remains-pull', {
      foot: odin.position,
      follow: odin.id,
      dx: sx,
      dy: sy,
      angle: Math.atan2(end - sy, -sx),
      arc: way * remainsRules.arc,
      seed: p.seed,
      at: born,
      change: p.recipe === 'remains-patch'
        ? { speed: way, shape: 'ashMark', tones: ['stone'], toneB: 'rime', size: [4 * r.scale, 5 * r.scale], align: 'upright' }
        : { speed: way, size: [1.2 * r.scale, 1.6 * r.scale] },
    });
    burstAt(s, town, 'remains-tick', { foot: odin.position, follow: odin.id, lift: -end, seed: p.seed + 0x51, at: born + life });
  });
  return true;
}
/** Remains nobody draws in: their pieces simply go. */
function sink(s: WorldRendererState, town: Town, r: Remains): void {
  const system = particlesOf(s, town);
  for (const p of r.pieces) system.endSeed(p.seed);
}
/** With the rounds on: remains lie through the day and are drawn into Odin all at once when it is held. */
function absorbAtDayEnd(s: WorldRendererState, town: Town, state: RemainsState, now: number): void {
  while (state.lying.length > remainsRules.roundCap) sink(s, town, state.lying.shift()!);
  const day = roundOutlook(town), odin = odinOf(town);
  if (!day || day.phase !== 'breather' || day.round <= 0) return;
  if (state.absorbed !== day.round) {
    state.absorbed = day.round;
    // With reduced motion nothing flies: the remains simply go.
    if (s.reducedMotion || !odin) {
      for (const r of state.lying) sink(s, town, r);
      state.lying.length = 0;
      return;
    }
    const order = [...state.lying].sort((a, b) => distance(a.foot, odin.position) - distance(b.foot, odin.position)),
      gap = Math.min(remainsRules.stream, remainsRules.absorb / Math.max(1, order.length));
    // Nearest first and quickening: each next one a little sooner after the last.
    order.forEach((r, i) => { r.pullAt = now + gap * i * (1 - (0.4 * i) / Math.max(1, order.length)); });
  }
  let kept = 0;
  for (const r of state.lying) {
    if (r.pullAt !== undefined && now >= r.pullAt) {
      if (!pull(s, town, r, now)) sink(s, town, r);
      continue;
    }
    state.lying[kept++] = r;
  }
  state.lying.length = kept;
}
