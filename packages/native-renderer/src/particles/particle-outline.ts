import { Curves } from '../outline-curves';

type Loops = readonly Float32Array[];
const complete = new WeakMap<Loops, Curves>();
const small = new WeakMap<Loops, Curves>();
const tiny = new WeakMap<Loops, Curves>();
/** Size in device pixels below which nearly straight cubic segments may use their chord. */
export const smallParticleDiameter = 24;
const edgeError = .25;

type Point = readonly [number, number];
type Cubic = readonly [Point, Point, Point, Point];
const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** De Casteljau's split gives the exact control points on either side. */
function split([a, b, c, d]: Cubic, t: number): [Cubic, Cubic] {
  const ab = mix(a, b, t), bc = mix(b, c, t), cd = mix(c, d, t);
  const left = mix(ab, bc, t), right = mix(bc, cd, t), middle = mix(left, right, t);
  return [[a, ab, left, middle], [middle, right, cd, d]];
}

function followsChord([a, b, c, d]: Cubic, tolerance: number): boolean {
  const dx = d[0] - a[0], dy = d[1] - a[1], length = dx * dx + dy * dy;
  // If both controls are inside the chord's capsule, their whole convex hull is inside it too.
  for (const p of [b, c]) {
    const x = p[0] - a[0], y = p[1] - a[1];
    const t = length ? Math.max(0, Math.min(1, (x * dx + y * dy) / length)) : 0;
    if ((x - t * dx) ** 2 + (y - t * dy) ** 2 > tolerance) return false;
  }
  return true;
}

/** Up to three equal segments keep the outline without sending more points than its original cubic. */
function chords(curve: Cubic, tolerance: number): Point[] | undefined {
  if (followsChord(curve, tolerance)) return [curve[3]];
  for (let n = 2; n <= 3; n++) {
    let rest = curve;
    const ends: Point[] = [];
    for (let i = n; i > 1; i--) {
      const [part, next] = split(rest, 1 / i);
      if (!followsChord(part, tolerance)) break;
      ends.push(part[3]);
      rest = next;
    }
    if (ends.length === n - 1 && followsChord(rest, tolerance)) return [...ends, rest[3]];
  }
}

/** Local geometry shared even when the same chip is included in different world-space batches. */
export function particleOutline(loops: Loops, diameter: number): Curves {
  const cache = diameter ? (diameter === smallParticleDiameter ? small : tiny) : complete, saved = cache.get(loops);
  if (saved) return saved;
  const path = new Curves();
  let radius = 0;
  if (diameter) for (const loop of loops) for (let i = 0; i < loop.length; i += 2)
    radius = Math.max(radius, Math.hypot(loop[i], loop[i + 1]));
  const tolerance = diameter ? (2 * radius * edgeError / diameter) ** 2 : 0;
  for (const loop of loops) {
    path.moveTo(loop[0], loop[1]);
    for (let j = 2; j + 5 < loop.length; j += 6) {
      const ends = diameter && chords([[loop[j - 2], loop[j - 1]], [loop[j], loop[j + 1]], [loop[j + 2], loop[j + 3]],
        [loop[j + 4], loop[j + 5]]], tolerance);
      if (ends) {
        // A straight closing edge is already in close().
        const end = ends[ends.length - 1];
        if (j + 6 === loop.length && end[0] === loop[0] && end[1] === loop[1]) ends.pop();
        for (const [x, y] of ends) path.lineTo(x, y);
      } else path.cubicTo(loop[j], loop[j + 1], loop[j + 2], loop[j + 3], loop[j + 4], loop[j + 5]);
    }
    path.close();
  }
  path.codes = path.codes.slice(0, path.commands);
  path.points = path.points.slice(0, path.used);
  cache.set(loops, path);
  return path;
}

/** One solid fleck as a rectangle of the same area, centred on its visible ink. */
interface Fleck {
  width: number;
  height: number;
  boxArea: number;
  path?: Curves;
}
const flecks = new WeakMap<Loops, Fleck>();
/** Maximum width and height of the projected control bounds, in device pixels. */
export const fleckPixels = 8;
export function particleFleck(loops: Loops): Fleck | null {
  if (loops.length !== 1 || loops[0].length < 8) return null;
  const cached = flecks.get(loops);
  if (cached !== undefined) return cached;
  const loop = loops[0];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < loop.length; i += 2) {
    left = Math.min(left, loop[i]); right = Math.max(right, loop[i]);
    top = Math.min(top, loop[i + 1]); bottom = Math.max(bottom, loop[i + 1]);
  }
  const w = right - left, h = bottom - top, boxArea = w * h;
  const fleck: Fleck = { width: w, height: h, boxArea };
  flecks.set(loops, fleck);
  if (!boxArea) return fleck;

  // Sample the contour once. Signed triangle areas give its area and centroid, including curved edges.
  let x = loop[0], y = loop[1], twiceArea = 0, momentX = 0, momentY = 0;
  for (let j = 2; j + 5 < loop.length; j += 6) {
    const ax = x, ay = y;
    for (let k = 1; k <= 8; k++) {
      const t = k / 8, u = 1 - t;
      const nextX = u ** 3 * ax + 3 * u * u * t * loop[j] + 3 * u * t * t * loop[j + 2] + t ** 3 * loop[j + 4];
      const nextY = u ** 3 * ay + 3 * u * u * t * loop[j + 1] + 3 * u * t * t * loop[j + 3] + t ** 3 * loop[j + 5];
      const cross = x * nextY - nextX * y;
      twiceArea += cross;
      momentX += (x + nextX) * cross; momentY += (y + nextY) * cross;
      x = nextX; y = nextY;
    }
  }
  const closing = x * loop[1] - loop[0] * y;
  twiceArea += closing;
  momentX += (x + loop[0]) * closing;
  momentY += (y + loop[1]) * closing;
  const fraction = Math.abs(twiceArea) / (2 * boxArea);
  // Keep thin diagonal strokes and crescents whose direction the bounding rectangle would lose.
  if (fraction < 0.4) return fleck;
  const ratio = Math.sqrt(Math.min(1, fraction)), hx = w * ratio / 2, hy = h * ratio / 2;
  const cx = Math.max(left + hx, Math.min(right - hx, momentX / (3 * twiceArea)));
  const cy = Math.max(top + hy, Math.min(bottom - hy, momentY / (3 * twiceArea)));
  const path = new Curves().moveTo(cx - hx, cy - hy).lineTo(cx + hx, cy - hy)
    .lineTo(cx + hx, cy + hy).lineTo(cx - hx, cy + hy).close();
  path.codes = path.codes.slice(0, path.commands);
  path.points = path.points.slice(0, path.used);
  fleck.path = path;
  return fleck;
}
