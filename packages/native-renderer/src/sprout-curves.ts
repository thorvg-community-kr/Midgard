// A closed pen path starts at a named landmark. Each following six coordinates are the
// outgoing handle, incoming handle and endpoint of a cubic, including the closing curve.
export type Point = readonly [
  number,
  number
];
export type Cubic = number[];
export type Knot = readonly [
  number,
  number,
  number?
];
export const point = (x: number, y: number): Point => [x, y];
export const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
export const mul = (p: Point, k: number): Point => [p[0] * k, p[1] * k];
export const lerp = (a: Point, b: Point, t: number): Point => add(a, mul(sub(b, a), t));
export const mag = (a: Point): number => Math.hypot(a[0], a[1]);
export const norm = (a: Point): Point => mul(a, 1 / (mag(a) || 1));
export const normal = (a: Point): Point => [-a[1], a[0]];
export const offset = (a: Point, d: Point, k: number): Point => add(a, mul(d, k));
export const rad = (deg: number): number => deg * Math.PI / 180;
export const polar = (a: number): Point => [Math.cos(a), Math.sin(a)];
export const angle = (v: Point): number => Math.atan2(v[1], v[0]);
export const turn = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const limit = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
/** Corners have short or zero handles. Smooth knots bisect the incoming and outgoing
 * directions; handles are limited by both adjoining edges so a tiny fold cannot loop. */
export function contour(knots: readonly Knot[]): Cubic {
  const n = knots.length;
  const handles = knots.map(([x, y, round = .72], i) => {
    const before = knots[(i + n - 1) % n], after = knots[(i + 1) % n];
    const a = point(x - before[0], y - before[1]), b = point(after[0] - x, after[1] - y);
    return mul(norm(add(norm(a), norm(b))), Math.min(mag(a), mag(b)) * .52 * round);
  });
  const curve: Cubic = [knots[0][0], knots[0][1]];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    curve.push(knots[i][0] + handles[i][0], knots[i][1] + handles[i][1], knots[j][0] - handles[j][0], knots[j][1] - handles[j][1], knots[j][0], knots[j][1]);
  }
  return curve;
}
export type MapPoint = (x: number, y: number) => Point;
export function mapped(c: Cubic, f: MapPoint): Cubic {
  const out: Cubic = [];
  for (let i = 0; i < c.length; i += 2)
    out.push(...f(c[i], c[i + 1]));
  return out;
}
export const frame = (origin: Point, xAxis: Point, yAxis = normal(xAxis)): MapPoint => (x, y) => [origin[0] + xAxis[0] * x + yAxis[0] * y, origin[1] + xAxis[1] * x + yAxis[1] * y];
export function ellipse(x: number, y: number, rx: number, ry: number): Cubic {
  const a = rx * .55228475, b = ry * .55228475;
  return [x, y - ry, x + a, y - ry, x + rx, y - b, x + rx, y, x + rx, y + b, x + a, y + ry, x, y + ry,
    x - a, y + ry, x - rx, y + b, x - rx, y, x - rx, y - b, x - a, y - ry, x, y - ry];
}
export interface DrawingPart {
  name: string;
  ink: string;
  path: Cubic;
}
export interface Drawing {
  parts: DrawingPart[];
  marks: Record<string, Point>;
}
/** Flatten for the distant crowd. The control hull lies inside a capsule around each
 * accepted chord. The common winding makes overlapping pieces within a paint slot add. */
export function distantContour(p: Cubic): number[] {
  const samples: number[] = [p[0], p[1]];
  const chordError = (x: number, y: number, a: Point, b: Point): number => {
    const dx = b[0] - a[0], dy = b[1] - a[1], t = limit(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
  };
  function segment(a: Point, b: Point, c: Point, d: Point): void {
    if (Math.max(chordError(...b, a, d), chordError(...c, a, d)) <= .28) {
      samples.push(...d);
      return;
    }
    const ab = lerp(a, b, .5), bc = lerp(b, c, .5), cd = lerp(c, d, .5);
    const left = lerp(ab, bc, .5), right = lerp(bc, cd, .5), middle = lerp(left, right, .5);
    segment(a, ab, left, middle);
    segment(middle, right, cd, d);
  }
  for (let i = 2; i < p.length; i += 6)
    segment(point(p[i - 2], p[i - 1]), point(p[i], p[i + 1]), point(p[i + 2], p[i + 3]), point(p[i + 4], p[i + 5]));
  // Remove nearly straight runs across neighbouring cubic knots as well. Both
  // errors together stay under 1.2 paper units (0.19 pixels on the widest view).
  const points = [samples[0], samples[1]];
  function simplify(first: number, last: number): void {
    const a = point(samples[first], samples[first+1]), b = point(samples[last], samples[last+1]);
    let worst = .88, at = 0;
    for (let i=first+2;i<last;i+=2) {
      const gap = chordError(samples[i],samples[i+1],a,b);
      if (gap>worst) { worst=gap; at=i; }
    }
    if (at) { simplify(first,at); simplify(at,last); }
    else points.push(...b);
  }
  simplify(0,samples.length-2);
  // A very thin mark still has its original winding at the crowd cut.
  if (points.length < 8) points.splice(0,points.length,...samples);
  let area = 0;
  for (let i = 2; i < points.length; i += 2)
    area += points[i - 2] * points[i + 1] - points[i] * points[i - 1];
  if (area >= 0)
    return points;
  const reversed: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2)
    reversed.push(points[i], points[i + 1]);
  return reversed;
}

/** A middle exposure draws the pen edge slightly inward. The same normal
 * moves a knot and both of its handles, keeping corners and tangency intact. The
 * maximum inset is 0.22 units on the 177-unit paper figure. The two keys stay exact. */
export function tweenContour(a: Cubic, b: Cubic, t: number): Cubic {
  if (t === 0) return a;
  if (t === 1) return b;
  const path = a.map((v, i) => v + (b[i] - v) * t);
  if (a.every((v, i) => v === b[i])) return a;
  const count = (path.length - 2) / 6;
  const edges: Point[] = [];
  let area = 0;
  for (let i = 0; i < count; i++) {
    const at = 6 * i, next = at + 6;
    edges.push(norm(point(path[next] - path[at], path[next + 1] - path[at + 1])));
    area += path[at] * path[next + 1] - path[next] * path[at + 1];
  }
  const amount = Math.sign(area) * .22 * 4 * t * (1 - t);
  const offsets = edges.map((edge, i) => mul(normal(norm(add(edges[(i + count - 1) % count], edge))), amount));
  const move = (at: number, by: Point) => { path[at] += by[0]; path[at + 1] += by[1]; };
  move(0, offsets[0]);
  for (let i = 0; i < count; i++) {
    const at = 2 + i * 6, end = offsets[(i + 1) % count];
    move(at, offsets[i]); move(at + 2, end); move(at + 4, end);
  }
  return path;
}
