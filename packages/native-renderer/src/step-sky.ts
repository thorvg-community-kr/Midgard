// The sky of the campaign's steps (`campaign-steps.ts`, the experiment `steps`): rain and storms in the first and snow
// in the second come through the sky's own weather; in Muspell's step ash comes down and embers drift up over the land
// in view, flat flakes and sparks of the one particle system, and the overcast reddens and dims a little. The user,
// 2026-12-01, asked whether ash and embers should drift in the fire step: "Yes."
import { shownStep } from '../../engine/src/campaign-steps';
import { unproject } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { duskInk, mixTone, palette } from '../../content/src/midgard-palette';
import type { Town } from '../../engine/src/town';
import { particlesOf } from './particles/particle-system';
import { viewRect } from './world-depth';
import type { WorldRendererState } from './world-renderer-state';

export const ashRules = {
  /** Tiles between two of the ash's sources over the land in view, and flakes and embers a second from each. */
  cell: 3,
  flakes: 0.35,
  embers: 0.2,
  /** How high above the ground a flake starts, in pixels. */
  high: 120,
  /** The overcast's dim at its fullest, and its tone: the fire's shade fallen toward dusk. */
  dim: 110,
  /** Seconds the reddened sky takes to come and go. */
  ease: 4,
};
const sky = mixTone(palette.fire.shade, duskInk, 0.35);
const shown = new WeakMap<WorldRendererState, { dim: number; at: number }>();
/** Ash and embers, and the reddened overcast, while Muspell's step is shown; call after the weather each frame. */
export function ashfall(s: WorldRendererState, town: Town, seconds: number): void {
  const fire = shownStep(town) === 2;
  let state = shown.get(s);
  if (!state) shown.set(s, (state = { dim: 0, at: seconds }));
  const step = Math.min(1, Math.max(0, seconds - state.at) / ashRules.ease);
  state.at = seconds;
  const was = state.dim;
  state.dim = Math.max(0, Math.min(1, state.dim + (fire ? step : -step)));
  // Only while it reddens or stays red is the overcast given again: the weather's own fill holds otherwise.
  if (state.dim > 0 || was > 0) {
    const grey = s.overcast.color?.[3] ?? 0;
    s.overcast.fill(sky[0], sky[1], sky[2], Math.round(Math.max(grey, ashRules.dim * state.dim)));
  }
  if (!fire || s.reducedMotion || s.viewWidth <= 0) return;
  const particles = particlesOf(s, town),
    view = viewRect(s),
    wind = town.climate().wind,
    corners = [unproject(view.x, view.y), unproject(view.x + view.w, view.y), unproject(view.x, view.y + view.h), unproject(view.x + view.w, view.y + view.h)],
    c = ashRules.cell,
    x0 = Math.floor(Math.min(...corners.map((p) => p.x)) / c), x1 = Math.ceil(Math.max(...corners.map((p) => p.x)) / c),
    y0 = Math.floor(Math.min(...corners.map((p) => p.y)) / c), y1 = Math.ceil(Math.max(...corners.map((p) => p.y)) / c);
  for (let cx = x0; cx <= x1; ++cx)
    for (let cy = y0; cy <= y1; ++cy) {
      const jitter = hash01(cx, cy, 0xa5f),
        foot = { x: (cx + jitter) * c, y: (cy + hash01(cy, cx, 0xa60)) * c };
      particles.stream(`ash:${cx}:${cy}`, 'ash-fall', ashRules.flakes, { foot, dy: -ashRules.high, seed: cx * 7919 + cy }, s.view.zoom, wind, jitter);
      particles.stream(`ember:${cx}:${cy}`, 'ash-ember', ashRules.embers, { foot, seed: cx * 104729 + cy }, s.view.zoom, wind, jitter * 0.7);
    }
}
