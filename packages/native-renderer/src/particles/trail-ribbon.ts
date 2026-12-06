// Trails as flat filled ribbons: one closed outline along a spine, widest where the trail is fresh and tapered to
// sharp tips at both ends, written corner by corner into a sink (`Rings` of `outline-rings.ts`, so a trail goes into
// the same batched outline as the particles of its tone). A trail is never a stroke, a gradient or a fade: it is
// built along its path, held on 2s, and leaves by thinning and breaking into pieces that drift apart.
//
// The spine is either the analytic path of what made it (a shot's arc, a swing's arc, a spear's line, a tree's fall)
// or the recent positions of a moving thing (`TrailHistory`). The width follows the look guide's brush (B0):
// w(v) = W · min(v/τt, 1)^pt · min((1 − v)/τh, 1)^ph · (1 + β·sin πv), tail at v = 0, head at v = 1.
import { hash01 } from '../../../engine/src/numeric';

/** Where the curves go: `Curves` (`outline-curves.ts`) has exactly these three. */
export interface TrailSink {
  moveTo(x: number, y: number): unknown;
  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): unknown;
  close(): unknown;
}
/** A point on a spine and its unit tangent (tail to head). */
export interface SpinePoint {
  x: number;
  y: number;
  tx: number;
  ty: number;
}
/** A path from its tail (u = 0) to its head (u = 1), by share of its length. */
export interface Spine {
  readonly length: number;
  at(u: number, out: SpinePoint): SpinePoint;
}
/** The brush: its widest width in pixels and how it tapers to its tail and to its head. */
export interface Taper {
  width: number;
  /** Shares of the length the tail and the head take to reach full width; 1 and above meet in a lens. */
  tail: number;
  head: number;
  /** 1 a straight-sided point, above 1 a needle, 0.5 a round end. */
  tailPower?: number;
  headPower?: number;
  /** A swell in the middle (0 none). */
  bulge?: number;
  /** −1 to 1: more of the width on the right of the way (+1) or the left (−1): a crescent's inner edge. */
  bias?: number;
}

const scratchA: SpinePoint = { x: 0, y: 0, tx: 1, ty: 0 };
/** Corners of the edges being built: grown once, never allocated per ribbon. */
let edgeX = new Float32Array(64),
  edgeY = new Float32Array(64);

/** A straight spine from (x0, y0) to (x1, y1). */
export function lineSpine(x0: number, y0: number, x1: number, y1: number): Spine {
  const length = Math.hypot(x1 - x0, y1 - y0) || 1e-6,
    tx = (x1 - x0) / length,
    ty = (y1 - y0) / length;
  return {
    length,
    at(u, out) {
      out.x = x0 + (x1 - x0) * u;
      out.y = y0 + (y1 - y0) * u;
      out.tx = tx;
      out.ty = ty;
      return out;
    },
  };
}
/**
 * An arc of an ellipse about (cx, cy) with radii rx, ry (a swing seen on the ground's slant: ry = rx · squash), from
 * angle `a0` turning `sweep` radians (positive turns clockwise on screen). The tail is at a0.
 */
export function arcSpine(cx: number, cy: number, rx: number, ry: number, a0: number, sweep: number): Spine {
  const length = Math.abs(sweep) * (rx + ry) * 0.5 || 1e-6,
    sign = Math.sign(sweep) || 1;
  return {
    length,
    at(u, out) {
      const a = a0 + sweep * u,
        dx = -Math.sin(a) * rx * sign,
        dy = Math.cos(a) * ry * sign,
        d = Math.hypot(dx, dy) || 1;
      out.x = cx + Math.cos(a) * rx;
      out.y = cy + Math.sin(a) * ry;
      out.tx = dx / d;
      out.ty = dy / d;
      return out;
    },
  };
}
/**
 * A part of a shot's flight: a straight way from (sx, sy) to (ex, ey) lifted by a parabola of height `arc`, from
 * the flight's share `u0` (the tail) to `u1` (the head). A comet's tail is the way it has just flown.
 */
export function flightSpine(sx: number, sy: number, ex: number, ey: number, arc: number, u0: number, u1: number): Spine {
  const pos = (s: number, out: SpinePoint) => {
    out.x = sx + (ex - sx) * s;
    out.y = sy + (ey - sy) * s - 4 * arc * s * (1 - s);
    const dx = ex - sx,
      dy = ey - sy - 4 * arc * (1 - 2 * s),
      d = Math.hypot(dx, dy) || 1;
    out.tx = dx / d;
    out.ty = dy / d;
    return out;
  };
  // The arc is short against its way: its chord times a small bow is near enough for widths.
  const a = pos(u0, { x: 0, y: 0, tx: 1, ty: 0 }),
    b = pos(u1, { x: 0, y: 0, tx: 1, ty: 0 }),
    length = Math.hypot(b.x - a.x, b.y - a.y) * (1 + (8 / 3) * (arc / (Math.hypot(ex - sx, ey - sy) || 1)) ** 2) || 1e-6;
  return { length, at: (u, out) => pos(u0 + (u1 - u0) * u, out) };
}
/** A spine through points (x, y pairs, tail first), by arc length. */
export function pointsSpine(points: ArrayLike<number>, count = points.length / 2): Spine {
  const lengths = new Float32Array(Math.max(1, count));
  for (let i = 1; i < count; i++) lengths[i] = lengths[i - 1] + Math.hypot(points[i * 2] - points[i * 2 - 2], points[i * 2 + 1] - points[i * 2 - 1]);
  const length = lengths[count - 1] || 1e-6;
  return {
    length,
    at(u, out) {
      if (count < 2) {
        out.x = points[0];
        out.y = points[1];
        out.tx = 1;
        out.ty = 0;
        return out;
      }
      const want = Math.max(0, Math.min(1, u)) * length;
      let i = 1;
      while (i < count - 1 && lengths[i] < want) i++;
      const seg = lengths[i] - lengths[i - 1] || 1e-6,
        k = (want - lengths[i - 1]) / seg,
        dx = points[i * 2] - points[i * 2 - 2],
        dy = points[i * 2 + 1] - points[i * 2 - 1],
        d = Math.hypot(dx, dy) || 1;
      out.x = points[i * 2 - 2] + dx * k;
      out.y = points[i * 2 - 1] + dy * k;
      out.tx = dx / d;
      out.ty = dy / d;
      return out;
    },
  };
}

/** The width at share `v` of a ribbon (0 tail, 1 head), in pixels. */
export function widthAt(taper: Taper, v: number): number {
  const t = Math.min(v / Math.max(taper.tail, 1e-6), 1),
    h = Math.min((1 - v) / Math.max(taper.head, 1e-6), 1);
  if (t <= 0 || h <= 0) return 0;
  return taper.width * Math.pow(t, taper.tailPower ?? 1) * Math.pow(h, taper.headPower ?? 1) * (1 + (taper.bulge ?? 0) * Math.sin(Math.PI * v));
}
/**
 * One ribbon from `from` to `to` (shares of the spine), as one closed outline of 2·stations − 2 corners with sharp
 * tips at both ends. Stations crowd the tips (cosine spacing) so the points stay sharp with few corners. With
 * `envelope`, the width is taken at the share of the whole spine (a piece cut from a mass keeps the mass's width) and
 * the cut ends get a short taper of their own; else the taper runs over the piece. `offset` moves it sideways
 * (positive to the right of the way), `lift` up the screen.
 */
export function ribbon(
  sink: TrailSink,
  spine: Spine,
  taper: Taper,
  from = 0,
  to = 1,
  stations = 9,
  envelope = false,
  offset = 0,
  lift = 0,
): void {
  const n = Math.max(3, stations | 0),
    bias = taper.bias ?? 0,
    span = to - from;
  if (span <= 0) return;
  if (edgeX.length < n * 2) {
    edgeX = new Float32Array(n * 4);
    edgeY = new Float32Array(n * 4);
  }
  const xs = edgeX,
    ys = edgeY;
  let widest = 0;
  for (let i = 0; i < n; i++) {
    const v = (1 - Math.cos((Math.PI * i) / (n - 1))) / 2,
      u = from + span * v,
      p = spine.at(u, scratchA);
    let w = envelope ? widthAt(taper, u) * Math.min(v / 0.15, 1) * Math.min((1 - v) / 0.15, 1) : widthAt(taper, v);
    if (i === 0 || i === n - 1) w = 0;
    widest = Math.max(widest, w);
    // The right of the way on screen (y down): (−ty, tx).
    const nx = -p.ty,
      ny = p.tx,
      cx = p.x + nx * offset,
      cy = p.y + ny * offset - lift;
    xs[i] = cx + nx * w * (1 + bias) * 0.5;
    ys[i] = cy + ny * w * (1 + bias) * 0.5;
    xs[n + i] = cx - nx * w * (1 - bias) * 0.5;
    ys[n + i] = cy - ny * w * (1 - bias) * 0.5;
  }
  if (widest < 0.05) return;
  // Tail tip, the left edge to the head, the head tip, the right edge back: one closed spline through them, sharp
  // only at the two tips.
  const m = 2 * n - 2;
  if (loopX.length < m) {
    loopX = new Float32Array(m * 2);
    loopY = new Float32Array(m * 2);
  }
  loopX[0] = xs[0];
  loopY[0] = ys[0];
  let k = 1;
  for (let i = 1; i < n - 1; i++, k++) {
    loopX[k] = xs[n + i];
    loopY[k] = ys[n + i];
  }
  loopX[k] = xs[n - 1];
  loopY[k] = ys[n - 1];
  k++;
  for (let i = n - 2; i >= 1; i--, k++) {
    loopX[k] = xs[i];
    loopY[k] = ys[i];
  }
  smoothInto(sink, loopX, loopY, m, 0, n - 1);
}
let loopX = new Float32Array(64),
  loopY = new Float32Array(64);
/**
 * A closed Catmull-Rom spline through `count` points written as cubics, sharp at the corners `a` and `b` (a ribbon's
 * two tips): the curve leaves a sharp corner straight toward its neighbour.
 */
function smoothInto(sink: TrailSink, xs: Float32Array, ys: Float32Array, count: number, a: number, b: number): void {
  const at = (i: number) => (i + count) % count,
    sharp = (i: number) => at(i) === a || at(i) === b;
  sink.moveTo(xs[0], ys[0]);
  for (let i = 0; i < count; i++) {
    const p = at(i - 1),
      q = at(i + 1),
      r = at(i + 2),
      c1x = sharp(i) ? xs[i] + (xs[q] - xs[i]) / 3 : xs[i] + (xs[q] - xs[p]) / 6,
      c1y = sharp(i) ? ys[i] + (ys[q] - ys[i]) / 3 : ys[i] + (ys[q] - ys[p]) / 6,
      c2x = sharp(q) ? xs[q] - (xs[q] - xs[i]) / 3 : xs[q] - (xs[r] - xs[i]) / 6,
      c2y = sharp(q) ? ys[q] - (ys[q] - ys[i]) / 3 : ys[q] - (ys[r] - ys[i]) / 6;
    sink.cubicTo(c1x, c1y, c2x, c2y, xs[q], ys[q]);
  }
  sink.close();
}

/**
 * How a trail lives, one row a kind. Frames are counted at sixty a second from the trail's birth; the spine is the
 * caller's (built anew for each drawing). Widths are pixels at zoom 1 and are scaled by the caller's zoom.
 */
export interface TrailRecipe {
  /** Frames from birth until the reach is whole (it grows from the tail toward the head first), the peak, the break. */
  reach: number;
  peak: number;
  breakAt: number;
  /** Frames until it is gone. */
  life: number;
  /** Frames a drawing is held: 1 smooth, 2 on twos. */
  held: number;
  taper: Taper;
  /** Corners along it: more for a long or bent ribbon. */
  stations: number;
  /** Share of the peak width at its first drawing. */
  thinStart: number;
  /** After the break: how many pieces, the share of the length left as gaps, how each drawing thins it (×), and how far (pixels a drawing) the pieces drift apart sideways and along. */
  pieces: number;
  gaps: number;
  thinning: number;
  drift: number;
  /** A lighter companion ribbon on the outer side: its share of the width, its offset (pixels) and its share of the length (from the head back). */
  companion?: { width: number; offset: number; length: number };
  /** Fixed length of the ribbon, as a share of the spine kept behind the head (a comet keeps 0.35 of its flight). */
  keep?: number;
}

/** What a trail looks like at one drawing: the pieces (shares of the spine), their width scale and drift. */
export interface TrailPose {
  drawing: number;
  /** Pairs of from, to. */
  pieces: number[];
  width: number;
  drift: number;
  alive: boolean;
}
const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** The pose of a trail of `recipe` at `age` seconds after its birth (seed varies the cuts). */
export function trailPose(recipe: TrailRecipe, age: number, seed: number, out: TrailPose = { drawing: 0, pieces: [], width: 0, drift: 0, alive: false }): TrailPose {
  const frame = Math.floor((age * 60) / recipe.held) * recipe.held;
  out.drawing = frame / recipe.held;
  out.pieces.length = 0;
  out.alive = frame >= 0 && frame < recipe.life;
  if (!out.alive) return out;
  const reach = recipe.reach > 0 ? easeOutExpo(Math.min(1, (frame + recipe.held) / recipe.reach)) : 1,
    keep = recipe.keep ?? 1;
  // The thickness lags the reach by one drawing and peaks on the peak drawing.
  const grow = recipe.peak > 0 ? Math.min(1, frame / recipe.peak) : 1;
  out.width = recipe.thinStart + (1 - recipe.thinStart) * grow;
  out.drift = 0;
  const head = reach,
    tail = Math.max(0, head - keep);
  if (frame < recipe.breakAt) {
    out.pieces.push(tail, head);
    return out;
  }
  const drawings = (frame - recipe.breakAt) / recipe.held + 1;
  out.width *= Math.pow(recipe.thinning, drawings);
  out.drift = recipe.drift * drawings;
  const n = Math.max(1, recipe.pieces),
    length = head - tail,
    gap = (length * Math.min(0.9, recipe.gaps * (0.6 + 0.4 * drawings))) / Math.max(1, n - 1 || 1);
  // Cuts fall unevenly along the mass (big, medium, small); the smallest piece leaves first.
  let at = tail,
    sum = 0,
    most = 0;
  for (let k = 0; k < n; k++) {
    const w = 0.6 + 0.8 * hash01(seed, k, 0, 0x7a11);
    sum += w;
    most = Math.max(most, w);
  }
  const solid = Math.max(0, length - gap * (n - 1));
  for (let k = 0; k < n; k++) {
    const w = 0.6 + 0.8 * hash01(seed, k, 0, 0x7a11),
      part = (solid * w) / sum;
    // The smallest pieces go first: a piece whose share of the widest falls under 0.12 after thinning is not drawn.
    if ((out.width * w) / most > 0.12) out.pieces.push(at, at + part);
    at += part + gap;
  }
  return out;
}

/**
 * Draws a trail of `recipe` along `spine` at `age` into `main` (and its companion into `light`), widths scaled by
 * `zoom`. Pieces after the break drift apart: alternately to either side and along the way.
 */
const posed: TrailPose = { drawing: 0, pieces: [], width: 0, drift: 0, alive: false },
  taperScratch: Taper = { width: 0, tail: 1, head: 1 };
export function drawTrail(main: TrailSink, light: TrailSink | null, recipe: TrailRecipe, spine: Spine, age: number, seed: number, zoom = 1): boolean {
  const pose = trailPose(recipe, age, seed, posed);
  if (!pose.alive || !pose.pieces.length) return pose.alive;
  const t = recipe.taper,
    taper = taperScratch;
  taper.tail = t.tail;
  taper.head = t.head;
  taper.tailPower = t.tailPower;
  taper.headPower = t.headPower;
  taper.bulge = t.bulge;
  taper.width = t.width * pose.width * zoom;
  taper.bias = t.bias ?? 0;
  const
    broken = pose.pieces.length > 2 || pose.drift > 0;
  for (let k = 0; k < pose.pieces.length; k += 2) {
    const side = (k / 2) % 2 ? -1 : 1,
      offset = broken ? side * pose.drift * zoom * (0.6 + 0.8 * hash01(seed, k, 1, 0x7a11)) : 0;
    ribbon(main, spine, taper, pose.pieces[k], pose.pieces[k + 1], recipe.stations, broken, offset);
  }
  const c = recipe.companion;
  if (c && light) {
    const head = pose.pieces[pose.pieces.length - 1],
      from = Math.max(pose.pieces[0], head - (head - pose.pieces[0]) * c.length);
    taper.width *= c.width;
    taper.bias = 0;
    ribbon(light, spine, taper, from, head, Math.max(5, recipe.stations - 2), broken, c.offset * zoom + pose.drift * zoom * 1.3);
  }
  return true;
}

/** Recent positions of a moving thing, for a trail that follows no known path: a fixed ring of samples. */
export class TrailHistory {
  readonly xs: Float32Array;
  readonly ys: Float32Array;
  readonly ts: Float32Array;
  private head = 0;
  private size = 0;
  constructor(
    readonly capacity = 16,
    /** Pixels it must move before a new sample is kept. */
    readonly step = 2,
  ) {
    this.xs = new Float32Array(capacity);
    this.ys = new Float32Array(capacity);
    this.ts = new Float32Array(capacity);
  }
  push(t: number, x: number, y: number): void {
    if (this.size) {
      const last = (this.head - 1 + this.capacity) % this.capacity;
      if (Math.hypot(x - this.xs[last], y - this.ys[last]) < this.step) return;
    }
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    this.ts[this.head] = t;
    this.head = (this.head + 1) % this.capacity;
    this.size = Math.min(this.capacity, this.size + 1);
  }
  /** The samples younger than `span` seconds, tail first, as a spine (null with fewer than two). */
  spine(now: number, span: number, into?: Float32Array): Spine | null {
    const out = into ?? new Float32Array(this.capacity * 2);
    let n = 0;
    for (let k = this.size - 1; k >= 0; k--) {
      const i = (this.head - 1 - k + this.capacity * 2) % this.capacity;
      if (now - this.ts[i] > span) continue;
      out[n * 2] = this.xs[i];
      out[n * 2 + 1] = this.ys[i];
      n++;
    }
    return n >= 2 ? pointsSpine(out, n) : null;
  }
}

/**
 * The trails the game needs (see `studies/fx/pixel-to-vector.md`, section 7). Widths in pixels at zoom 1, where a
 * tree child is 11.4 pixels tall.
 */
export const trailRecipes = {
  /** An arrow's pale speed sliver behind the head; the caller gives the stretch of the arc it covers (about a shaft's length). */
  arrowStreak: { reach: 0, peak: 0, breakAt: 99, life: 99, held: 1, taper: { width: 1.8, tail: 0.9, head: 0.12, tailPower: 1.3 }, stations: 5, thinStart: 1, pieces: 1, gaps: 0, thinning: 1, drift: 0 },
  /** A staff's bolt: a comet tail of the last third of its flight that breaks into motes behind it. */
  boltComet: { reach: 4, peak: 4, breakAt: 99, life: 99, held: 2, taper: { width: 3.2, tail: 0.85, head: 0.1, tailPower: 1.5, bulge: 0.15 }, stations: 9, thinStart: 0.5, pieces: 1, gaps: 0, thinning: 1, drift: 0, companion: { width: 0.45, offset: 1.6, length: 0.6 }, keep: 0.32 },
  /** A meteor's thick flame tail of the way it fell (`boss-meteor`), dark fire under a lit companion. */
  meteorTail: { reach: 3, peak: 3, breakAt: 99, life: 99, held: 2, taper: { width: 12, tail: 0.85, head: 0.2, tailPower: 1.3, bulge: 0.3 }, stations: 9, thinStart: 0.5, pieces: 1, gaps: 0, thinning: 1, drift: 0, companion: { width: 0.5, offset: 2, length: 0.65 }, keep: 0.4 },
  /** What is left of the tail as the meteor lands: it breaks into pieces that thin and drift up. */
  meteorBreak: { reach: 0, peak: 0, breakAt: 0, life: 20, held: 2, taper: { width: 12, tail: 0.85, head: 0.2, tailPower: 1.3, bulge: 0.3 }, stations: 9, thinStart: 1, pieces: 3, gaps: 0.22, thinning: 0.7, drift: 0.9, companion: { width: 0.5, offset: 2, length: 0.65 } },
  /** A sword's crescent: a sickle over 120° of the swing, reach first, held at the peak, breaks in 2. */
  swordArc: { reach: 3, peak: 4, breakAt: 8, life: 16, held: 2, taper: { width: 3.4, tail: 0.7, head: 0.25, tailPower: 1.4, bias: 0.5 }, stations: 11, thinStart: 0.3, pieces: 2, gaps: 0.12, thinning: 0.7, drift: 0.8, companion: { width: 0.35, offset: 2.2, length: 0.7 } },
  /** An axe's: shorter and heavier, a hooked head, breaks into 2 wedges. */
  axeArc: { reach: 3, peak: 4, breakAt: 8, life: 14, held: 2, taper: { width: 4.6, tail: 0.6, head: 0.3, tailPower: 1.2, bias: 0.6, bulge: 0.2 }, stations: 9, thinStart: 0.35, pieces: 2, gaps: 0.15, thinning: 0.68, drift: 1 },
  /** A maul's: a short heavy downward sweep, held two drawings, then the ground takes over (crack, dust). */
  maulArc: { reach: 2, peak: 4, breakAt: 10, life: 16, held: 2, taper: { width: 4.4, tail: 0.55, head: 0.35, tailPower: 1.1, bias: 0.5, bulge: 0.25 }, stations: 9, thinStart: 0.5, pieces: 2, gaps: 0.2, thinning: 0.65, drift: 0.8 },
  /** A shot's last stretch after it lands: the streak or the comet left in the air breaks into pieces and is gone. */
  /** A raider's claw or bite raking across what it strikes: a thin hooked crescent, quick and broken. */
  clawArc: { reach: 2, peak: 3, breakAt: 6, life: 11, held: 2, taper: { width: 2.6, tail: 0.75, head: 0.15, tailPower: 1.5, bias: 0.55 }, stations: 7, thinStart: 0.3, pieces: 2, gaps: 0.18, thinning: 0.65, drift: 0.6 },
  /** An enemy archer's arrow: a pale streak thicker than ours, so a volley reads as a threat. */
  boneStreak: { reach: 0, peak: 0, breakAt: 99, life: 99, held: 1, taper: { width: 1.8, tail: 0.9, head: 0.12, tailPower: 1.3 }, stations: 5, thinStart: 1, pieces: 1, gaps: 0, thinning: 1, drift: 0 },
  shotBreak: { reach: 0, peak: 0, breakAt: 0, life: 14, held: 2, taper: { width: 2, tail: 0.9, head: 0.12, tailPower: 1.3 }, stations: 5, thinStart: 1, pieces: 2, gaps: 0.25, thinning: 0.7, drift: 0.5 },
  cometBreak: { reach: 0, peak: 0, breakAt: 0, life: 18, held: 2, taper: { width: 3.2, tail: 0.85, head: 0.1, tailPower: 1.5, bulge: 0.15 }, stations: 9, thinStart: 1, pieces: 3, gaps: 0.2, thinning: 0.72, drift: 0.7, companion: { width: 0.45, offset: 1.6, length: 0.6 } },
  /** A fireball's tail: thicker and swelling, its dark flame under a lit companion, broken into licks as it lands. */
  fireTail: { reach: 3, peak: 3, breakAt: 99, life: 99, held: 2, taper: { width: 4.6, tail: 0.8, head: 0.3, tailPower: 1.3, bulge: 0.3 }, stations: 9, thinStart: 0.5, pieces: 1, gaps: 0, thinning: 1, drift: 0, companion: { width: 0.5, offset: 1.4, length: 0.65 }, keep: 0.42 },
  fireBreak: { reach: 0, peak: 0, breakAt: 0, life: 16, held: 2, taper: { width: 4.6, tail: 0.8, head: 0.3, tailPower: 1.3, bulge: 0.3 }, stations: 9, thinStart: 1, pieces: 3, gaps: 0.24, thinning: 0.7, drift: 1, companion: { width: 0.5, offset: 1.4, length: 0.65 } },
  /** An icicle's streak: a thin straight pale sliver, crisp, kept short. */
  iceStreak: { reach: 0, peak: 0, breakAt: 99, life: 99, held: 1, taper: { width: 2.4, tail: 0.9, head: 0.1, tailPower: 1.6 }, stations: 5, thinStart: 1, pieces: 1, gaps: 0, thinning: 1, drift: 0 },
  /** A runner's long tail along the ground behind its low head (`runner-fire`): flame under a lit companion. */
  runnerTail: { reach: 3, peak: 3, breakAt: 99, life: 99, held: 2, taper: { width: 3.8, tail: 0.85, head: 0.25, tailPower: 1.4, bulge: 0.25 }, stations: 9, thinStart: 0.5, pieces: 1, gaps: 0, thinning: 1, drift: 0, companion: { width: 0.45, offset: 1.3, length: 0.7 }, keep: 0.3 },
  /** A frost runner's streak: a pale sliver behind its shard, crisp, longer than an icicle's. */
  runnerStreak: { reach: 2, peak: 2, breakAt: 99, life: 99, held: 2, taper: { width: 2.4, tail: 0.9, head: 0.1, tailPower: 1.5 }, stations: 7, thinStart: 0.5, pieces: 1, gaps: 0, thinning: 1, drift: 0, companion: { width: 0.4, offset: 1, length: 0.6 }, keep: 0.3 },
  /** A ground shockwave's arc: a quarter of a ring that thins as it widens (the caller grows its radius). */
  shockArc: { reach: 0, peak: 0, breakAt: 99, life: 99, held: 2, taper: { width: 2.6, tail: 0.4, head: 0.4, tailPower: 1.2 }, stations: 7, thinStart: 1, pieces: 1, gaps: 0, thinning: 1, drift: 0 },
  /** A giant cry's wave: a broad broken arc with a pale edge riding on it. */
  cryArc: { reach: 0, peak: 0, breakAt: 99, life: 99, held: 2, taper: { width: 11, tail: 0.35, head: 0.35, tailPower: 1.2, bulge: 0.2 }, stations: 11, thinStart: 1, pieces: 2, gaps: 0.18, thinning: 1, drift: 0, companion: { width: 0.4, offset: 1.2, length: 0.8 } },
  /** A spear's thrust: one straight sliver along the thrust, longer than the spear, gone fast. */
  spearThrust: { reach: 2, peak: 2, breakAt: 6, life: 12, held: 2, taper: { width: 2.2, tail: 0.85, head: 0.08, tailPower: 1.8 }, stations: 7, thinStart: 0.6, pieces: 2, gaps: 0.25, thinning: 0.6, drift: 0.4 },
  // Odin's side's own swings (the user, 2026-12-05: "Our side's basic attacks seem far too thin compared to the enemies'."):
  // a dark body with a pale edge riding on it, wider, longer and held longer than a raider's claw.
  bladeArc: { reach: 3, peak: 4, breakAt: 10, life: 20, held: 2, taper: { width: 5.6, tail: 0.6, head: 0.22, tailPower: 1.3, bias: 0.5, bulge: 0.15 }, stations: 13, thinStart: 0.45, pieces: 2, gaps: 0.12, thinning: 0.72, drift: 0.8, companion: { width: 0.5, offset: 1.1, length: 0.8 } },
  cleaveArc: { reach: 3, peak: 4, breakAt: 10, life: 18, held: 2, taper: { width: 6.6, tail: 0.55, head: 0.3, tailPower: 1.2, bias: 0.6, bulge: 0.25 }, stations: 11, thinStart: 0.5, pieces: 2, gaps: 0.15, thinning: 0.7, drift: 1, companion: { width: 0.45, offset: 1.3, length: 0.75 } },
  crushArc: { reach: 2, peak: 4, breakAt: 12, life: 20, held: 2, taper: { width: 7, tail: 0.5, head: 0.35, tailPower: 1.1, bias: 0.5, bulge: 0.3 }, stations: 11, thinStart: 0.55, pieces: 2, gaps: 0.2, thinning: 0.68, drift: 0.8, companion: { width: 0.42, offset: 1.4, length: 0.75 } },
  thrustLine: { reach: 2, peak: 2, breakAt: 8, life: 16, held: 2, taper: { width: 4, tail: 0.85, head: 0.1, tailPower: 1.6 }, stations: 9, thinStart: 0.6, pieces: 2, gaps: 0.22, thinning: 0.65, drift: 0.4, companion: { width: 0.45, offset: 0.7, length: 0.85 } },
  /** A tree child's arrow: as thick as a raider's bone arrow, its streak breaking as it lands. */
  shaftStreak: { reach: 0, peak: 0, breakAt: 99, life: 99, held: 1, taper: { width: 2.2, tail: 0.9, head: 0.12, tailPower: 1.3 }, stations: 5, thinStart: 1, pieces: 1, gaps: 0, thinning: 1, drift: 0 },
  /** A merged unit's charge or glide: a thick sliver the length of the way it went (`kind-skill-fx.ts`). */
  skillLance: { reach: 3, peak: 3, breakAt: 9, life: 16, held: 2, taper: { width: 5, tail: 0.85, head: 0.1, tailPower: 1.6 }, stations: 9, thinStart: 0.6, pieces: 3, gaps: 0.25, thinning: 0.6, drift: 0.6 },
  /** A dash's wake on the ground (`dash-wake.ts`): one long sliver thin where the dash began and swelling toward where it
   * is, both ends rounded like a puff's edge, its reach paced by the dash; after it arrives it parts in two and thins away in flat steps on threes. */
  dashWake: { reach: 12, peak: 12, breakAt: 15, life: 45, held: 3, taper: { width: 1, tail: 0.9, head: 0.22, tailPower: 0.55, headPower: 0.5, bulge: 0.12 }, stations: 13, thinStart: 0.35, pieces: 2, gaps: 0.12, thinning: 0.8, drift: 0.5, companion: { width: 0.5, offset: 0.12, length: 0.7 } },
  /** A boss's gouge of bare earth (`dash-wake.ts`): a flat capsule scraped in at once, lying two seconds, then thinning
   * away in flat steps on threes. */
} satisfies Record<string, TrailRecipe>;
export type TrailName = keyof typeof trailRecipes;
