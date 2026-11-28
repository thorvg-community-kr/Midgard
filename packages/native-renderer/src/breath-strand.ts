// A strand of breath that travels a way through points: Odin's breath on the two trees.
import { pen, type Contour } from './outline-form';

export type Vec = readonly [number, number];
export interface Strand {
  /** Its widest, and how far it wanders from the way. */
  width: number;
  stray: number;
  phase: number;
}
/** Where the way is `u` points along, and which way is across it there. */
export function wayAt(way: readonly Vec[], u: number): { at: Vec; across: Vec } {
  const last = way.length - 1,
    c = Math.max(0, Math.min(last - 1e-6, u)),
    i = Math.floor(c),
    t = c - i,
    p0 = way[Math.max(0, i - 1)],
    p1 = way[i],
    p2 = way[i + 1],
    p3 = way[Math.min(last, i + 2)],
    spline = (a: number, b: number, d: number, e: number): [number, number] => [
      0.5 * (2 * b + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (-a + 3 * b - 3 * d + e) * t * t * t),
      0.5 * (-a + d + 2 * (2 * a - 5 * b + 4 * d - e) * t + 3 * (-a + 3 * b - 3 * d + e) * t * t),
    ],
    [px, dx] = spline(p0[0], p1[0], p2[0], p3[0]),
    [py, dy] = spline(p0[1], p1[1], p2[1], p3[1]),
    size = Math.hypot(dx, dy) || 1;
  return { at: [px, py], across: [-dy / size, dx / size] };
}
/** The strand between `tail` and `head` (in points along the way) as one closed outline of smooth cubics. */
export function breathStretch(way: readonly Vec[], strand: Strand, tail: number, head: number, seconds: number): Contour | null {
  const a = Math.max(0, tail),
    b = Math.min(way.length - 1, head);
  if (b - a < 0.05) return null;
  const steps = Math.max(3, Math.ceil((b - a) * 4)),
    left: [number, number][] = [],
    right: [number, number][] = [];
  for (let k = 0; k <= steps; k++) {
    const u = a + ((b - a) * k) / steps,
      s = Math.max(0, Math.min(1, (u - tail) / (head - tail))),
      { at, across } = wayAt(way, u),
      // Pointed at both ends and fullest a little behind the head.
      half = (strand.width / 2) * Math.sin(Math.PI * s) ** 0.6 * (0.4 + 0.6 * s),
      off = strand.stray * Math.sin(u * 1.9 + strand.phase - seconds * 5) * Math.sin(Math.PI * s),
      x = at[0] + across[0] * off,
      y = at[1] + across[1] * off;
    left.push([x + across[0] * half, y + across[1] * half]);
    right.push([x - across[0] * half, y - across[1] * half]);
  }
  const outline = pen(left[0][0], left[0][1]).curve(...left.slice(1));
  outline.line(right[steps][0], right[steps][1]);
  return outline.curve(...right.slice(0, steps).reverse()).close();
}
