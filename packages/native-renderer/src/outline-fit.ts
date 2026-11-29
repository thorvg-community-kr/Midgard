// The fewest cubics that follow a smooth closed outline within a tolerance: Schneider's algorithm ("An algorithm for
// automatically fitting digitized curves", Graphics Gems): fit one cubic with the run's own end tangents, reparametrise
// by Newton steps, and where it still strays split at the worst point with one tangent shared by both halves, so the
// outline stays smooth at every join. ThorVG flattens every cubic again whenever the view moves; a limb outlined by a
// cubic between every two of its samples costs many times what its shape needs.
import { point, type Point } from '../../engine/src/geometry';

/** World pixels an outline may stray: a third of a screen pixel at the closest zoom (12). */
export const outlineTolerance = 1 / 36;
export type Piece = readonly [Point, Point, Point, Point];

const bez = (q: Piece, t: number): Point => {
  const u = 1 - t,
    a = u * u * u,
    b = 3 * u * u * t,
    c = 3 * u * t * t,
    d = t * t * t;
  return point(a * q[0].x + b * q[1].x + c * q[2].x + d * q[3].x, a * q[0].y + b * q[1].y + c * q[2].y + d * q[3].y);
};
const unit = (x: number, y: number): Point => {
  const n = Math.hypot(x, y);
  return n > 1e-12 ? point(x / n, y / n) : point(0, 0);
};

/**
 * The closed Catmull-Rom curve through `points` (as `smoothClosed` in branch-shape.ts draws it) refitted with as few
 * cubics as keep within `tolerance` of it. Starts at the first point.
 */
export function fitClosedCatmullRom(points: readonly Point[], tolerance = outlineTolerance): Piece[] {
  const n = points.length,
    at = (i: number) => points[(i + n) % n],
    pieces: Piece[] = [];
  for (let i = 0; i < n; ++i) {
    const p0 = at(i - 1),
      p1 = at(i),
      p2 = at(i + 1),
      p3 = at(i + 2);
    pieces.push([
      p1,
      point(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6),
      point(p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6),
      p2,
    ]);
  }
  // The curve densely: a few samples a source piece is enough to hold the fit to it.
  const steps = 6,
    dense: Point[] = [points[0]];
  for (const q of pieces)
    for (let k = 1; k <= steps; ++k) {
      const p = bez(q, k / steps),
        last = dense[dense.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) dense.push(p);
    }
  const start = pieces[0],
    leave = unit(start[1].x - start[0].x, start[1].y - start[0].y),
    fitted = fit(dense, leave, point(-leave.x, -leave.y), tolerance * 0.8, 0);
  return fitted && fitted.length < pieces.length ? fitted : pieces;
}

function fit(points: readonly Point[], left: Point, right: Point, tolerance: number, depth: number): Piece[] | null {
  const first = points[0],
    last = points[points.length - 1];
  if (points.length === 2) {
    const d = Math.hypot(last.x - first.x, last.y - first.y) / 3;
    return [[first, point(first.x + left.x * d, first.y + left.y * d), point(last.x + right.x * d, last.y + right.y * d), last]];
  }
  let u = chordParams(points),
    curve = generate(points, u, left, right),
    [error, split] = worst(points, curve, u);
  if (error < tolerance) return [curve];
  if (error < tolerance * 16)
    for (let i = 0; i < 12; ++i) {
      u = reparametrised(points, u, curve);
      curve = generate(points, u, left, right);
      [error, split] = worst(points, curve, u);
      if (error < tolerance) return [curve];
    }
  if (depth > 20) return null;
  split = Math.max(1, Math.min(points.length - 2, split));
  const center = unit(points[split - 1].x - points[split + 1].x, points[split - 1].y - points[split + 1].y),
    a = fit(points.slice(0, split + 1), left, center, tolerance, depth + 1),
    b = fit(points.slice(split), point(-center.x, -center.y), right, tolerance, depth + 1);
  return a && b ? [...a, ...b] : null;
}
function chordParams(points: readonly Point[]): number[] {
  const u = [0];
  for (let i = 1; i < points.length; ++i) u.push(u[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const total = u[u.length - 1] || 1;
  return u.map((x) => x / total);
}
/** The cubic from the first point to the last, leaving along `left` and arriving along `right`, nearest the points. */
function generate(points: readonly Point[], u: readonly number[], left: Point, right: Point): Piece {
  const first = points[0],
    last = points[points.length - 1];
  let c00 = 0,
    c01 = 0,
    c11 = 0,
    x0 = 0,
    x1 = 0;
  for (let i = 0; i < points.length; ++i) {
    const t = u[i],
      s = 1 - t,
      b1 = 3 * t * s * s,
      b2 = 3 * t * t * s,
      a1 = point(left.x * b1, left.y * b1),
      a2 = point(right.x * b2, right.y * b2),
      base = s * s * s + b1,
      tip = b2 + t * t * t,
      dx = points[i].x - (first.x * base + last.x * tip),
      dy = points[i].y - (first.y * base + last.y * tip);
    c00 += a1.x * a1.x + a1.y * a1.y;
    c01 += a1.x * a2.x + a1.y * a2.y;
    c11 += a2.x * a2.x + a2.y * a2.y;
    x0 += a1.x * dx + a1.y * dy;
    x1 += a2.x * dx + a2.y * dy;
  }
  const det = c00 * c11 - c01 * c01,
    seg = Math.hypot(last.x - first.x, last.y - first.y);
  let alphaL = Math.abs(det) > 1e-12 ? (x0 * c11 - x1 * c01) / det : 0,
    alphaR = Math.abs(det) > 1e-12 ? (c00 * x1 - c01 * x0) / det : 0;
  if (alphaL < 1e-6 * seg || alphaR < 1e-6 * seg) alphaL = alphaR = seg / 3;
  return [first, point(first.x + left.x * alphaL, first.y + left.y * alphaL), point(last.x + right.x * alphaR, last.y + right.y * alphaR), last];
}
function worst(points: readonly Point[], curve: Piece, u: readonly number[]): [number, number] {
  let most = 0,
    at = points.length >> 1;
  for (let i = 1; i < points.length - 1; ++i) {
    const p = bez(curve, u[i]),
      d = Math.hypot(p.x - points[i].x, p.y - points[i].y);
    if (d > most) {
      most = d;
      at = i;
    }
  }
  return [most, at];
}
function reparametrised(points: readonly Point[], u: readonly number[], q: Piece): number[] {
  return u.map((t, i) => {
    const s = 1 - t,
      p = bez(q, t),
      d1x = 3 * (s * s * (q[1].x - q[0].x) + 2 * s * t * (q[2].x - q[1].x) + t * t * (q[3].x - q[2].x)),
      d1y = 3 * (s * s * (q[1].y - q[0].y) + 2 * s * t * (q[2].y - q[1].y) + t * t * (q[3].y - q[2].y)),
      d2x = 6 * (s * (q[2].x - 2 * q[1].x + q[0].x) + t * (q[3].x - 2 * q[2].x + q[1].x)),
      d2y = 6 * (s * (q[2].y - 2 * q[1].y + q[0].y) + t * (q[3].y - 2 * q[2].y + q[1].y)),
      ex = p.x - points[i].x,
      ey = p.y - points[i].y,
      num = ex * d1x + ey * d1y,
      den = d1x * d1x + d1y * d1y + ex * d2x + ey * d2y;
    return Math.abs(den) > 1e-12 ? Math.min(1, Math.max(0, t - num / den)) : t;
  });
}
