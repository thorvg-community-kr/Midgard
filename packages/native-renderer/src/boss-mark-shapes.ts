// The outlines of a boss pattern's shaped danger marks (`danger-marks.ts`: a sector for a cone, wedge or sweep, a band
// for a line), on the ground's slant, relative to the mark's anchor: a sector's point at the boss's feet, a band's
// start. The same flat stain as the slam's round (`ground-telegraphs.ts`): an uneven edge of long swells, its fill
// growing out from the anchor to the edge on the blow, cracks run out as filled wedges. No ring and no stroke.
import { project, type Point } from '../../engine/src/geometry';
import type { MarkShape } from '../../engine/src/danger-marks';
import { appendSmooth, jitter } from './combat-paint';
import type { ShapeNode } from './paint';

/** Where a shaped mark is anchored: what its fill grows out of. */
export const anchorOf = (shape: MarkShape): Point => (shape.kind === 'band' ? shape.from : shape.at);
const rel = (anchor: Point, p: Point): [number, number] => {
  const a = project(anchor.x, anchor.y), q = project(p.x, p.y);
  return [q.x - a.x, q.y - a.y];
};
const at = (o: Point, a: number, r: number): Point => ({ x: o.x + Math.cos(a) * r, y: o.y + Math.sin(a) * r });
/** A gentle swell along an edge, so it is never a ruled line. */
const swell = (seed: number, salt: number, u: number, wobble: number) =>
  1 + wobble * (Math.sin(u * 5.1 + jitter(seed, salt) * 6.28) * 0.6 + Math.sin(u * 8.3 + jitter(seed, salt + 1) * 6.28) * 0.4);

/**
 * Appends the outline of `shape` grown by `pad` tiles and reaching `share` of its way out from its anchor (a sector's
 * reach, a band's length), with an uneven edge of `wobble`.
 */
export function appendShapeOutline(node: ShapeNode, shape: MarkShape, pad: number, share: number, wobble: number, seed: number): ShapeNode {
  const anchor = anchorOf(shape), pts: number[] = [], sharp: number[] = [];
  const push = (p: Point) => pts.push(...rel(anchor, p));
  if (shape.kind === 'sector') {
    const reach = shape.inner + (shape.radius - shape.inner) * share + pad,
      half = Math.min(Math.PI * 0.98, shape.half + pad / Math.max(0.5, shape.radius)),
      n = Math.max(4, Math.ceil((half * 2 * reach) / 0.6)),
      inner = Math.max(0, shape.inner - pad);
    sharp.push(0);
    for (let i = 0; i <= n; ++i) {
      const u = i / n, a = shape.facing - half + 2 * half * u;
      push(at(shape.at, a, reach * (i === 0 || i === n ? 1 : swell(seed, 3, u, wobble))));
    }
    sharp.push(n);
    if (inner > 0.15) {
      const m = Math.max(2, Math.ceil((half * 2 * inner) / 0.6));
      sharp.push(n + 1);
      for (let i = 0; i <= m; ++i) push(at(shape.at, shape.facing + half - 2 * half * (i / m), inner));
      sharp.push(n + 1 + m);
    } else {
      // The point stands a little back behind the boss's feet so its tip is rounded, not a needle.
      push(at(shape.at, shape.facing + Math.PI, pad + 0.12));
    }
  } else if (shape.kind === 'band') {
    const dx = shape.to.x - shape.from.x, dy = shape.to.y - shape.from.y, full = Math.hypot(dx, dy) || 1e-6,
      ux = dx / full, uy = dy / full, nx = -uy, ny = ux, length = full * share,
      half = shape.half + pad, n = Math.max(2, Math.ceil(length / 0.7));
    const side = (s: number, u: number, w: number): Point =>
      ({ x: shape.from.x + ux * u + nx * w * s, y: shape.from.y + uy * u + ny * w * s });
    for (let i = 0; i <= n; ++i) push(side(1, -pad + (length + 2 * pad) * (i / n), half * swell(seed, 5, i / n, wobble)));
    // The far end rounds off, as the near end does.
    push({ x: shape.from.x + ux * (length + pad + half * 0.45), y: shape.from.y + uy * (length + pad + half * 0.45) });
    for (let i = n; i >= 0; --i) push(side(-1, -pad + (length + 2 * pad) * (i / n), half * swell(seed, 7, i / n, wobble)));
    push({ x: shape.from.x - ux * (pad + half * 0.45), y: shape.from.y - uy * (pad + half * 0.45) });
  }
  return pts.length >= 6 ? appendSmooth(node, pts, sharp, 0.9) : node;
}
/** Cracks running out through a shaped mark as filled wedges, each `share` of its length grown. */
export function appendShapeCracks(node: ShapeNode, shape: MarkShape, share: number, seed: number): ShapeNode {
  if (share <= 0) return node;
  const anchor = anchorOf(shape), runs: [Point, Point][] = [];
  if (shape.kind === 'sector') {
    const count = shape.half > 0.8 ? 6 : 4;
    for (let i = 0; i < count; ++i) {
      const a = shape.facing + shape.half * 0.85 * (((i + jitter(seed, 60 + i) * 0.6) / count) * 2 - 1),
        r0 = Math.max(0.2, shape.inner), r1 = r0 + (shape.radius * (0.6 + 0.25 * jitter(seed, 80 + i)) - r0) * share;
      runs.push([at(shape.at, a, r0), at(shape.at, a + (jitter(seed, 90 + i) - 0.5) * 0.2, r1)]);
    }
  } else if (shape.kind === 'band') {
    const dx = shape.to.x - shape.from.x, dy = shape.to.y - shape.from.y, full = Math.hypot(dx, dy) || 1e-6,
      a = Math.atan2(dy, dx), count = Math.max(2, Math.min(5, Math.round(full / 1.6)));
    for (let i = 0; i < count; ++i) {
      const u = ((i + 0.3 + 0.4 * jitter(seed, 60 + i)) / count) * full,
        start = { x: shape.from.x + Math.cos(a) * u, y: shape.from.y + Math.sin(a) * u },
        turn = a + (i % 2 ? 1 : -1) * (0.35 + 0.3 * jitter(seed, 70 + i));
      runs.push([start, at(start, turn, Math.min(1.3, full / count) * 0.8 * share)]);
    }
  }
  for (const [i, [from, to]] of runs.entries()) {
    const [sx, sy] = rel(anchor, from), [ex, ey] = rel(anchor, to),
      vx = ex - sx, vy = ey - sy, len = Math.hypot(vx, vy);
    if (len < 1) continue;
    const nx = -vy / len, ny = vx / len, w = Math.max(1.4, len * 0.06),
      bend = (jitter(seed, 100 + i) - 0.5) * len * 0.18,
      mx = sx + vx * 0.5 + nx * bend, my = sy + vy * 0.5 + ny * bend;
    appendSmooth(node, [sx + nx * w, sy + ny * w, mx + nx * w * 0.6, my + ny * w * 0.6, ex, ey, mx - nx * w * 0.6, my - ny * w * 0.6, sx - nx * w, sy - ny * w], [2], 0.8);
  }
  return node;
}
