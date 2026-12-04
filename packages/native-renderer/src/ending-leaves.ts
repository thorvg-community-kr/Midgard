// The ending's gilt leaves: as the sea turns blue, leaves of the World Tree drift down across the whole view, the
// same lens-shaped leaf of gilt the branch sheds (`gold-leaf`), in a handful of streams spread over the top of the
// view. Each stream stands on the ground at the view's foot so its leaves are drawn over all that stands, and falls the
// height of the view. None with reduced motion; the recipe's own cap keeps it to a couple of dozen leaves at once.
import { unproject } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { particlesOf } from './particles/particle-system';
import type { WorldRendererState } from './world-renderer-state';

export const endingLeafRules = { streams: 7, every: 1.6, fall: 7 };

/** Once a frame while the ending's leaves fall; `share` (0 to 1) thins them in. */
export function endingLeaves(s: WorldRendererState, town: Town, share: number): void {
  if (s.reducedMotion || share <= 0) return;
  const r = endingLeafRules,
    zoom = s.view.zoom,
    w = s.viewWidth / zoom,
    h = s.viewHeight / zoom,
    foot = unproject(s.view.x, s.view.y + h / 2 + 8),
    particles = particlesOf(s, town);
  for (let i = 0; i < r.streams; i++) {
    const across = ((i + 0.5) / r.streams - 0.5) * w * 1.1;
    particles.stream(`ending-leaf:${i}`, 'gold-leaf', share / r.every, {
      foot, dx: across, dy: -h - 20 - (i % 3) * 14, seed: i * 31 + 5, change: { speed: h + 40, life: r.fall },
    }, zoom, town.climate().wind, -i * 0.37);
  }
}
