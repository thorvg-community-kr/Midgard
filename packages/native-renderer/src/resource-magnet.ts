// Acquiring feels like a magnet (the user: "polish the resource acquisition animation, effects and particles ...
// Particles → with icons and so on, so that it feels like acquiring: a magnet and so on"). The engine moves every
// resource at once (`odin-pouch.ts`) and tells where it went in `behaviour.poolMoves`; here each move looses the
// resource's own icon: drawn into Odin it lifts where it lay, hangs a beat and is pulled into him faster and faster,
// shrinking into him with two small flecks of its material (no ring: the user disliked the circle at Odin, 2026-11-30);
// handed to a builder it flies from him into its hands; put in at a store it pops up off the door. The count over Odin is the interface's (`acquired-count.ts`). Nothing of the game waits for it.
import { experiment } from '../../engine/src/experiments';
import { project } from '../../engine/src/geometry';
import { odinOf } from '../../engine/src/odin-identity';
import type { PoolMove } from '../../engine/src/behaviour-state';
import type { Town } from '../../engine/src/town';
import { odinHeight } from './odin-figure';
import { burstAt } from './particles/particle-emitters';
import { namedTone } from './particles/particle-tones';
import { recipes } from './particles/particle-recipes';
import { resourceIcon } from './resource-icons';
import type { WorldRendererState } from './world-renderer-state';

export const magnetRules = {
  /** Most pieces a move shows, however many it moved, and the time between them. */
  pieces: 3,
  stagger: 0.07,
  /** How high its pull bows over its way, as a share of the way. */
  arc: 0.28,
  /** Where on Odin it vanishes, as a share of his height, and where in a tree child's hands, in pixels. */
  into: 0.5,
  hands: 9,
};
/** Seconds from a move until its first piece lands: when its count shows. */
export const magnetLands = (): number => recipes['magnet-pull'].life;
const seen = new WeakMap<WorldRendererState, { town: Town; next: number }>();
/** Looses the pieces of every move since the last frame. */
export function updateResourceMagnet(s: WorldRendererState, town: Town): void {
  const behaviour = town.behaviour;
  let mark = seen.get(s);
  // A new town (a load, a new game) starts from what it holds now: nothing old flies.
  if (!mark || mark.town !== town) seen.set(s, (mark = { town, next: behaviour.nextPoolMove }));
  if (mark.next >= behaviour.nextPoolMove) return;
  for (const move of behaviour.poolMoves) {
    if (move.serial < mark.next) continue;
    mark.next = move.serial + 1;
    // Into Odin a resource simply arrives: its flight is behind the experiment `flights` (the user, 2026-12-02: "Make
    // the pulling off by default"); a builder receiving from him still sees it come.
    if (!s.reducedMotion && (move.kind === 'give' || experiment('flights'))) loose(s, town, move);
  }
}
function loose(s: WorldRendererState, town: Town, move: PoolMove): void {
  const icon = resourceIcon(move.product),
    tones = [namedTone(icon.material)],
    toneB = namedTone(icon.material + '.shade'),
    flecks = [tones[0], toneB],
    pieces = Math.min(magnetRules.pieces, move.count);
  if (move.kind === 'store') {
    for (let k = 0; k < pieces; ++k)
      burstAt(s, town, 'store-pop', { foot: move.from, lift: 4 + k * 3, seed: move.serial * 13 + k, at: move.at + k * magnetRules.stagger, tones, toneB, change: { shape: icon.shape } });
    burstAt(s, town, 'magnet-fleck', { foot: move.from, lift: 4, seed: move.serial * 13 + 7, at: move.at, tones: flecks });
    return;
  }
  // Into Odin, or out of him into a builder's hands: the piece follows whoever takes it.
  const odin = odinOf(town),
    taker = move.kind === 'into' ? odin : move.to !== undefined ? town.person(move.to) : null;
  if (!taker) return;
  const end = move.kind === 'into' ? odinHeight * magnetRules.into : magnetRules.hands,
    start = move.kind === 'into' ? 2 : odinHeight * magnetRules.into,
    to = project(taker.position.x, taker.position.y),
    from = project(move.from.x, move.from.y),
    sx = from.x - to.x,
    sy = from.y - to.y - start,
    ey = -end,
    way = Math.hypot(sx, ey - sy),
    life = magnetLands();
  for (let k = 0; k < pieces; ++k)
    burstAt(s, town, 'magnet-pull', {
      foot: taker.position,
      follow: taker.id,
      dx: sx + (k - 1) * 2.5,
      dy: sy - k * 1.5,
      angle: Math.atan2(ey - sy, -sx),
      arc: way * magnetRules.arc,
      seed: move.serial * 13 + k,
      at: move.at + k * magnetRules.stagger,
      tones,
      toneB,
      change: { speed: way, shape: icon.shape },
    });
  burstAt(s, town, 'magnet-fleck', {
    foot: taker.position,
    follow: taker.id,
    lift: end,
    seed: move.serial * 13 + 7,
    at: move.at + life + (pieces - 1) * magnetRules.stagger,
    tones: flecks,
  });
}
