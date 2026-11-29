// The World Tree's limbs and stalks and the wreath's are outlined through a point at every sample of their spine; the
// outline is refitted with the fewest cubics that keep within a third of a screen pixel at the closest zoom.
import { expect, it } from 'vitest';
import { fitClosedCatmullRom } from '../../packages/native-renderer/src/outline-fit';

type P = { x: number; y: number };
const bez = (q: readonly P[], t: number): P => {
  const u = 1 - t;
  return {
    x: u * u * u * q[0].x + 3 * u * u * t * q[1].x + 3 * u * t * t * q[2].x + t * t * t * q[3].x,
    y: u * u * u * q[0].y + 3 * u * u * t * q[1].y + 3 * u * t * t * q[2].y + t * t * t * q[3].y,
  };
};
/** The closed curve through `points` with Catmull-Rom tangents, as the limbs were drawn before, sampled densely. */
function throughEvery(points: P[]): P[] {
  const n = points.length,
    at = (i: number) => points[(i + n) % n],
    out: P[] = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)],
      q = [p1, { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }, { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }, p2];
    for (let k = 0; k < 40; k++) out.push(bez(q, k / 40));
  }
  return out;
}
const toSegment = (p: P, a: P, b: P) => {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
/** The farthest any point of one polyline lies from the other, both ways. */
function apart(a: P[], b: P[]): number {
  const one = (xs: P[], ys: P[]) => Math.max(...xs.map((p) => Math.min(...ys.map((q, i) => toSegment(p, q, ys[(i + 1) % ys.length])))));
  return Math.max(one(a, b), one(b, a));
}

it('outlines a stalk with far fewer cubics, within a third of a pixel at zoom 12', () => {
  // A stalk 140 world pixels long, bending, thick at its root and thin at its tip: 48 samples a side.
  const side = (s: number) =>
    Array.from({ length: 48 }, (_, i) => {
      const u = i / 47,
        x = 140 * u,
        y = -30 * Math.sin(u * 2.2),
        w = 5 * (1 - 0.7 * u) * (1 + 0.06 * Math.sin(u * 29));
      return { x, y: y + s * w };
    });
  const points = [...side(-1), ...side(1).reverse()],
    pieces = fitClosedCatmullRom(points);
  expect(pieces.length).toBeLessThan(points.length / 2);
  const fitted = pieces.flatMap((q) => Array.from({ length: 40 }, (_, k) => bez(q, k / 40)));
  expect(apart(throughEvery(points), fitted)).toBeLessThan(1 / 36);
});
