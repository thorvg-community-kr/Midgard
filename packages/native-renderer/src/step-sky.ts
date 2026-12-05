// The sky of the campaign's steps (`campaign-steps.ts`, the experiment `steps`): rain and storms in the first and snow
// in the second come through the sky's own weather; in Muspell's step ash comes down and embers drift up over the land
// in view, flat flakes and sparks of the one particle system, and the overcast reddens and dims a little. The user,
// 2026-12-01, asked whether ash and embers should drift in the fire step: "Yes."
import { shownStep } from '../../engine/src/campaign-steps';
import { unproject } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { mixTone, palette } from '../../content/src/midgard-palette';
import type { Town } from '../../engine/src/town';
import { particlesOf } from './particles/particle-system';
import { viewRect } from './world-depth';
import { pictured } from './ash-lies';
import { ShapeNode } from './paint';
import { Rings } from './outline-rings';
import type { WorldRendererState } from './world-renderer-state';

export const ashRules = {
  /** Tiles between two of the ash's sources over the land in view, and flakes and embers a second from each. */
  cell: 3,
  flakes: 0.35,
  embers: 0.12,
  /** How high above the ground a flake starts, in pixels. */
  high: 120,
  /** Peak opacity of the ash veil. */
  dim: 75,
  /** Seconds the ash veil takes to come and go. */
  ease: 4,
};
const sky = mixTone(palette.ash.lit, palette.fire.shade, 0.33);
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
  fallAsh(s, town, seconds);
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
      particles.stream(`ember:${cx}:${cy}`, 'ash-ember', ashRules.embers, { foot, seed: cx * 104729 + cy }, s.view.zoom, wind, jitter * 0.7);
    }
}

/** Falling ash, as the snow falls (`snowRules` in `world-weather.ts`): each flake has its place in a world lattice of a
 * few layers of depth moved by the wind and the fall, so a zoom or a scroll shows more or fewer of the same flakes.
 * Larger and slower than snow, grey in two flat tones, each flake tumbling (its width turning over). */
export const ashFallRules = { cell: 128, layers: [0.75, 0.95, 1.15] as const, perCell: 7, most: 700, fall: 30, drift: 18, gust: 50 };
interface AshFall { at: number; x: number; y: number; lit: ShapeNode; shade: ShapeNode; rings: [Rings, Rings] }
const falls = new WeakMap<WorldRendererState, AshFall>();
const flakeLit = mixTone(palette.ashDrift.lit, palette.limewash.lit, 0.15), flakeShade = palette.ash.lit;
function fallAsh(s: WorldRendererState, town: Town, seconds: number): void {
  let a = falls.get(s);
  const amount = s.reducedMotion ? 0 : pictured(town).fall;
  if (!a) {
    if (amount <= 0) return;
    const lit = new ShapeNode().fill(flakeLit[0], flakeLit[1], flakeLit[2], 235), shade = new ShapeNode().fill(flakeShade[0], flakeShade[1], flakeShade[2], 235);
    a = { at: seconds, x: 0, y: 0, lit, shade, rings: [new Rings(), new Rings()] };
    falls.set(s, a);
    // Over the world with the snow, under the overlay.
    const at = s.world.children.indexOf(s.precipitation) + 1;
    s.world.children = [...s.world.children.slice(0, at), shade, lit, ...s.world.children.slice(at)];
  }
  const r = ashFallRules, zoom = Math.max(s.view.zoom, 0.15), scale = 1 / Math.max(zoom, 0.6), wind = town.climate().wind,
    dt = seconds >= a.at ? Math.min(0.25, seconds - a.at) : 0;
  a.at = seconds;
  a.x += (r.drift + r.gust * wind) * scale * dt;
  a.y += scale * dt;
  const [litRings, shadeRings] = a.rings;
  litRings.clear();
  shadeRings.clear();
  if (amount > 0 && s.viewWidth > 0) {
    const pixel = 1 / zoom, view = viewRect(s), slots = r.perCell;
    let drawn = 0;
    for (let layer = 0; layer < r.layers.length && drawn < r.most; ++layer) {
      const depth = r.layers[layer], ox = a.x * depth, oy = r.fall * depth * a.y,
        x0 = Math.floor((view.x - ox) / r.cell) - 1, x1 = Math.floor((view.x + view.w - ox) / r.cell) + 1,
        y0 = Math.floor((view.y - oy) / r.cell) - 1, y1 = Math.floor((view.y + view.h - oy) / r.cell) + 1;
      for (let cy = y0; cy <= y1 && drawn < r.most; ++cy)
        for (let cx = x0; cx <= x1 && drawn < r.most; ++cx)
          for (let i = 0; i < slots; ++i) {
            const salt = (cx * 7919 + cy * 104729 + layer * 31) | 0;
            if (hash01(11, i, salt, 4) >= amount) continue;
            const spin = hash01(11, i, salt, 6) * 6.2832,
              x = (cx + hash01(11, i, salt, 1)) * r.cell + ox + Math.sin(seconds * 0.9 + spin) * 9 * pixel,
              y = (cy + hash01(11, i, salt, 2)) * r.cell + oy;
            if (x < view.x - 8 || x > view.x + view.w + 8 || y < view.y - 8 || y > view.y + view.h + 8) continue;
            ++drawn;
            // A flat flake tumbling: its width turns over as it falls, its face changing tone with the turn.
            const size = (2.4 + hash01(11, i, salt, 5) * 2) * depth * pixel, turn = seconds * (1.2 + hash01(11, i, salt, 7) * 1.6) + spin,
              w = size * Math.max(0.18, Math.abs(Math.cos(turn))), h = size * 0.62, tilt = spin, c = Math.cos(tilt), sn = Math.sin(tilt),
              ring = Math.cos(turn) > 0 ? litRings : shadeRings;
            ring.corner(x + c * w, y + sn * w).corner(x - sn * h, y + c * h).corner(x - c * w, y - sn * w).corner(x + sn * h, y - c * h).close();
          }
    }
  }
  a.lit.outline(litRings);
  a.shade.outline(shadeRings);
}
