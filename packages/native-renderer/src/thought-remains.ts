// What a fallen enemy leaves. The user, 2026-11-30: "it would be good if the corpses stay, and after some time those
// corpses feel absorbed"; then, 2026-12-02: "The resources and corpses going straight [to Odin] seems better for
// optimisation too." and "Make the pulling off by default / always absorbed into Odin even when far away (the units'
// corpses)." So the engine pays Odin at the kill, wherever it fell (`odin-remains.ts`), and the picture keeps only the
// break: the body breaks, its pieces fall and lie flat beside a low patch of ash with rime on it a moment, and sink
// where they lie. With the experiment `flights` on, a kill the engine drew in also sends one of its pieces flying into
// Odin in the old rattle's pull, one flight a kill at most, one kill in `crowdEvery` in a crowd view, none out of view.
// Nothing is kept from frame to frame but each striker's last kill for the one-blow rule. Positions and pieces are
// `hash01` of the world's seed and the kill.
import { project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { odinOf } from '../../engine/src/odin-identity';
import { experiment } from '../../engine/src/experiments';
import { remainsDrawn } from '../../engine/src/odin-remains';
import type { Town } from '../../engine/src/town';
import { odinHeight } from './odin-figure';
import { burstAt } from './particles/particle-emitters';
import { particleBudget } from './particles/particle-budget';
import { recipes } from './particles/particle-recipes';
import type { WorldRendererState } from './world-renderer-state';

export const remainsRules = {
  /** Shards a kill leaves beside its patch; a guardian's (a boss's, `boss-raids.ts`: a big rattle into Odin); in a crowd
   * view; each further kill of one blow. */
  shards: 2,
  guardian: 16,
  crowdShards: 1,
  blowShards: 1,
  /** More monsters drawn than this, zoomed out, is a crowd view. */
  crowd: 40,
  /** Kills by one striker this close together are one blow (`blow-area.ts`). */
  sameBlow: 0.05,
  /** Seconds the pieces take to fall from the body to where they lie. */
  fall: 0.3,
  /** Seconds the pieces lie before they sink away: a pale mark, gone soon, never a heap of stones. */
  lie: 1.4,
  /** With `flights`, in a crowd view one kill in this many sends a piece flying into Odin. */
  crowdEvery: 3,
  /** How high a piece's pull bows, as a share of its way; where on Odin it vanishes, as a share of his height. */
  arc: 0.22,
  into: 0.55,
  /** How far the pieces lie from where it fell, in pixels at zoom 1. */
  spread: 7,
};
interface Piece {
  recipe: 'remains-patch' | 'remains-shard';
  dx: number;
  dy: number;
  seed: number;
}
const blows = new WeakMap<WorldRendererState, Map<number, number>>();

/**
 * An enemy has fallen at `foot`, its body `height` pixels tall: its pieces fall from it and lie there. `killer` is who
 * felled it (several kills of one blow leave one shard each after the first), `seed` the kill's own.
 */
export function leaveRemains(s: WorldRendererState, town: Town, creature: number, foot: Point, killer: number, seed: number, when: number, height: number, guardian = false): void {
  let last = blows.get(s);
  if (!last) blows.set(s, (last = new Map()));
  const crowded = s.view.zoom < particleBudget.wide && s.beasts.size > remainsRules.crowd,
    before = last.get(killer),
    sameBlow = killer >= 0 && before !== undefined && Math.abs(when - before) < remainsRules.sameBlow;
  if (killer >= 0) {
    if (last.size > 256) last.clear();
    last.set(killer, when);
  }
  const shards = guardian ? remainsRules.guardian : sameBlow ? remainsRules.blowShards : crowded ? remainsRules.crowdShards : remainsRules.shards,
    scale = guardian ? 2.4 : 1,
    world = town.map().seed(),
    pieces: Piece[] = [{ recipe: 'remains-patch', dx: 0, dy: 0, seed: (seed * 8) >>> 0 }];
  for (let k = 0; k < shards; ++k) {
    const a = hash01(world, seed, k, 0x7e3a) * Math.PI * 2,
      r = remainsRules.spread * scale * (0.45 + 0.55 * hash01(world, seed, k, 0x7e3b));
    pieces.push({ recipe: 'remains-shard', dx: Math.cos(a) * r, dy: Math.sin(a) * r * 0.5, seed: (seed * 8 + 1 + k) >>> 0 });
  }
  const lie = remainsRules.lie,
    landed = when + remainsRules.fall,
    // With the flights on, the first shard of a kill the engine drew in flies into Odin instead of lying.
    flies = experiment('flights') && !s.reducedMotion && !(crowded && hash01(world, seed, 0x7e3c) * remainsRules.crowdEvery >= 1) &&
      remainsDrawn(town).some((d) => d.creature === creature),
    flier = flies ? pieces.find((p) => p.recipe === 'remains-shard') : undefined;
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
    if (p === flier) continue;
    made += burstAt(s, town, p.recipe, {
      foot,
      dx: p.dx,
      dy: p.dy,
      seed: p.seed,
      at: p.recipe === 'remains-patch' ? when + remainsRules.fall * 0.5 : landed,
      change: { life: lie, ...(p.recipe === 'remains-patch' ? { size: [3.6 * scale, 4.6 * scale] } : { size: [1.2 * scale, 1.6 * scale] }) },
    });
  }
  // Out of view nothing was born, and nothing flies.
  if (made && flier) pull(s, town, foot, flier, scale, landed);
}

/** One piece of a kill leaves the ground and flies into Odin at `born`. */
function pull(s: WorldRendererState, town: Town, foot: Point, p: Piece, scale: number, born: number): void {
  const odin = odinOf(town);
  if (!odin) return;
  const to = project(odin.position.x, odin.position.y),
    from = project(foot.x, foot.y),
    end = -odinHeight * remainsRules.into,
    life = recipes['remains-pull'].life;
  const sx = from.x - to.x + p.dx,
    sy = from.y - to.y + p.dy,
    way = Math.hypot(sx, end - sy);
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
      ? { speed: way, shape: 'ashMark', tones: ['bone.shade'], toneB: 'rime', size: [3 * scale, 3.8 * scale], align: 'upright' }
      : { speed: way, size: [1.2 * scale, 1.6 * scale] },
  });
  burstAt(s, town, 'remains-tick', { foot: odin.position, follow: odin.id, lift: -end, seed: p.seed + 0x51, at: born + life });
}
