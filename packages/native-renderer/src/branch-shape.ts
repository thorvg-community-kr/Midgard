// A limb of the World Tree as flat two-tone shapes: a spine of smooth cubics, a width that swells and tapers along
// it, the lit upper side and the shade under it, and bark fissures that follow the curve. The outline is one smooth
// cubic curve through points offset from the spine, so a limb bends as one form and no join shows. Its water line,
// where it lies on or dips into the sea, is a dark shadow and a lip of foam under it.
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import { point, type Point } from '../../engine/src/geometry';
import { f32, hash01 } from '../../engine/src/numeric';
import { SceneNode, ShapeNode, type PaintNode, type Rgb } from './paint';
import { mix } from './vector-paint';
import { bandCalm } from './terrain-painter';
import { fitClosedCatmullRom } from './outline-fit';

export interface SpineSample {
  at: Point;
  /** Unit direction along the spine. */
  dir: Point;
  /** 0 at the start, 1 at the end. */
  u: number;
}
/** Points along a chain of cubics `[p0, c1, c2, p1, c1, c2, p2, ...]`, `steps` a cubic. */
export function sampleSpine(chain: readonly Point[], steps = 12): SpineSample[] {
  const out: SpineSample[] = [],
    cubics = Math.floor((chain.length - 1) / 3);
  for (let k = 0; k < cubics; ++k) {
    const [a, b, c, d] = chain.slice(k * 3, k * 3 + 4);
    for (let i = k ? 1 : 0; i <= steps; ++i) {
      const t = i / steps,
        m = 1 - t,
        x = m * m * m * a.x + 3 * m * m * t * b.x + 3 * m * t * t * c.x + t * t * t * d.x,
        y = m * m * m * a.y + 3 * m * m * t * b.y + 3 * m * t * t * c.y + t * t * t * d.y,
        dx = 3 * m * m * (b.x - a.x) + 6 * m * t * (c.x - b.x) + 3 * t * t * (d.x - c.x),
        dy = 3 * m * m * (b.y - a.y) + 6 * m * t * (c.y - b.y) + 3 * t * t * (d.y - c.y),
        len = Math.hypot(dx, dy) || 1;
      out.push({ at: point(x, y), dir: point(dx / len, dy / len), u: 0 });
    }
  }
  let total = 0;
  const lengths = out.map((s, i) => (total += i ? Math.hypot(s.at.x - out[i - 1].at.x, s.at.y - out[i - 1].at.y) : 0));
  for (let i = 0; i < out.length; ++i) out[i].u = total ? lengths[i] / total : 0;
  return out;
}
/** The side of the spine that faces down the screen (and right where it runs straight down): the shaded side. */
const under = (dir: Point): Point => {
  const n = point(-dir.y, dir.x);
  return n.y > 0.05 || (Math.abs(n.y) <= 0.05 && n.x > 0) ? n : point(-n.x, -n.y);
};
/** One point of an edge: `side` from -1 (the lit edge) to 1 (the shaded edge), as a part of half the width. */
const edgeAt = (s: SpineSample, width: number, side: number, dy = 0, turned = under): Point => {
  const n = turned(s.dir);
  return point(s.at.x + n.x * side * width * 0.5, s.at.y + n.y * side * width * 0.5 + dy);
};
/**
 * Appends a smooth closed outline through `points` (cubics by Catmull-Rom tangents), always wound the same way, so
 * outlines that overlap in one shape fill as one.
 */
// The branch, its veil and its shadow trace the same outlines in different tones: each is fitted once.
const fits = new Map<string, ReturnType<typeof fitClosedCatmullRom>>();
function smoothClosed(shape: ShapeNode, given: readonly Point[]): void {
  const n = given.length;
  if (n < 3) return;
  let area = 0;
  for (let i = 0; i < n; ++i) area += given[i].x * given[(i + 1) % n].y - given[(i + 1) % n].x * given[i].y;
  const points = area < 0 ? [...given].reverse() : given;
  // The curve through every point, refitted with the fewest cubics that keep to it (outline-fit.ts).
  const key = points.map((p) => `${p.x},${p.y}`).join(' ');
  let pieces = fits.get(key);
  if (!pieces) {
    if (fits.size >= 4096) fits.clear();
    fits.set(key, (pieces = fitClosedCatmullRom(points)));
  }
  shape.moveTo(f32(pieces[0][0].x), f32(pieces[0][0].y));
  for (const [, a, b, c] of pieces) shape.cubicTo(f32(a.x), f32(a.y), f32(b.x), f32(b.y), f32(c.x), f32(c.y));
  shape.close();
}
/** A band of the limb between two sides, over the samples whose `u` lies in [from, to]; `taper` narrows its ends. */
function band(
  shape: ShapeNode,
  samples: readonly SpineSample[],
  width: (u: number) => number,
  a: (u: number) => number,
  b: (u: number) => number,
  from = 0,
  to = 1,
  dy = 0,
  turned = under,
): void {
  const run = samples.filter((s) => s.u >= from && s.u <= to);
  if (run.length < 2) return;
  smoothClosed(shape, [
    ...run.map((s) => edgeAt(s, width(s.u), a(s.u), dy, turned)),
    ...run.reverse().map((s) => edgeAt(s, width(s.u), b(s.u), dy, turned)),
  ]);
}
/**
 * How far the sea has turned blue in the ending (`seaCalm`, set by the renderer with the ground's tones): a limb's
 * shadow and lip of foam on the water are of the sea's tones and turn with it, as the offshore band does.
 */
export const waterCalm = { value: 0 };
/** The limbs' water lines drawn, with which of the two each is. */
const waterLines = new WeakMap<ShapeNode, 'shadow' | 'foam'>();
const waterTone = (kind: 'shadow' | 'foam', calm: number): Rgb => {
  const turned = bandCalm(calm, 1, 5);
  return kind === 'shadow' ? mix(palette.sea.shade, palette.seaBlue.shade, turned) : mix(palette.surf.lit, palette.rime.lit, turned);
};
/** Gives every limb's water line under `root` the sea's present tones: a few times in the ending, never a frame. */
export function tintWaterLines(root: PaintNode, calm: number): void {
  if (root instanceof SceneNode) for (const child of root.children) tintWaterLines(child, calm);
  else if (root instanceof ShapeNode) {
    const kind = waterLines.get(root);
    if (kind) root.fill(...waterTone(kind, calm), 255);
  }
}
export interface LimbLook {
  material: MaterialName;
  /** Fissures in the bark: how many, and the seed that places them. */
  fissures: number;
  seed: number;
  /** Where the limb meets the water: [from, to] spans of `u` that lie on it, and `dips` the ends that go into it. */
  water?: { on: [number, number][]; dips: number[] };
  /** One flat tone for all of it (the veil). */
  tone?: readonly number[];
}
/** The shapes of one limb, back to front: its water line, lit body, shaded side, fissures. */
export function paintLimb(samples: readonly SpineSample[], width: (u: number) => number, look: LimbLook): ShapeNode[] {
  const fill = (c: readonly number[]) => new ShapeNode().fill(c[0], c[1], c[2], 255),
    material = palette[look.material],
    shapes: ShapeNode[] = [];
  if (look.tone) {
    const one = fill(look.tone);
    band(one, samples, width, () => -1, () => 1);
    return [one];
  }
  if (look.water) {
    const shadow = fill(waterTone('shadow', waterCalm.value)),
      foam = fill(waterTone('foam', waterCalm.value));
    waterLines.set(shadow, 'shadow');
    waterLines.set(foam, 'foam');
    for (const [from, to] of look.water.on) {
      // The shadow and the foam keep to a thin line under the limb, however thick it is.
      const w = Math.min(40, width((from + to) / 2));
      band(shadow, samples, width, () => 0.7, () => 1, from, to, w * 0.3);
      band(foam, samples, width, () => 0.88, () => 1, from, to, w * 0.12);
    }
    // Where an end goes into the sea: a flat ring of water round it.
    for (const u of look.water.dips) {
      const s = samples.reduce((best, x) => (Math.abs(x.u - u) < Math.abs(best.u - u) ? x : best)),
        w = width(u) * 1.1;
      for (const [shape, rx, ry, dy] of [
        [shadow, w * 0.95, w * 0.3, w * 0.12],
        [foam, w * 0.8, w * 0.2, 0],
      ] as const)
        shape.appendCircle(f32(s.at.x), f32(s.at.y + dy), f32(rx), f32(ry));
    }
    shapes.push(shadow, foam);
  }
  const body = fill(material.lit),
    dark = fill(material.shade),
    cracks = fill(material.shade);
  band(body, samples, width, () => -1, () => 1);
  // The shade is the underside, wider where the limb is thick, its border swelling gently along the curve.
  band(dark, samples, width, (u) => 0.05 + 0.14 * Math.sin(u * 17 + look.seed), () => 1);
  for (let i = 0; i < look.fissures; ++i) {
    const from = 0.02 + hash01(look.seed, i, 0xf1) * 0.9,
      to = Math.min(0.98, from + 0.05 + hash01(look.seed, i, 0xf2) * 0.1),
      side = -0.75 + hash01(look.seed, i, 0xf3) * 0.7,
      thin = 0.06 + hash01(look.seed, i, 0xf4) * 0.05,
      taper = (u: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, (u - from) / (to - from)))),
      wave = (u: number) => side + 0.08 * Math.sin(u * 23 + i);
    band(cracks, samples, width, (u) => wave(u) - thin * taper(u), (u) => wave(u) + thin * taper(u), from, to);
  }
  shapes.push(body, dark);
  if (look.fissures > 0) shapes.push(cracks);
  return shapes;
}
/** A spine through `knots`: a chain of cubics for `sampleSpine`, by Catmull-Rom tangents, ends held straight. */
export function throughKnots(knots: readonly Point[]): Point[] {
  const n = knots.length,
    at = (i: number) => knots[Math.max(0, Math.min(n - 1, i))],
    chain: Point[] = [knots[0]];
  for (let i = 0; i + 1 < n; ++i) {
    const p0 = at(i - 1),
      p1 = at(i),
      p2 = at(i + 1),
      p3 = at(i + 2);
    chain.push(point(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6), point(p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6), p2);
  }
  return chain;
}
/** Small wood that carries leaves: a spine and its width along it. */
export interface Twig {
  samples: SpineSample[];
  width: (u: number) => number;
}
/** A twig's shaded side is the one under it taken whole, so a twig that hangs straight down never swaps sides. */
function steadily(t: Twig): (dir: Point) => Point {
  const first = t.samples[0].at,
    last = t.samples[t.samples.length - 1].at,
    whole = under(point(last.x - first.x, last.y - first.y));
  return (dir) => {
    const n = point(-dir.y, dir.x);
    return n.x * whole.x + n.y * whole.y >= 0 ? n : point(-n.x, -n.y);
  };
}
/** How far a twig's shade shows past its lit wood on the side under it, as a part of half its width. */
const twigShade = 0.4;
/**
 * Twigs as small limbs, two flat shapes for all of them: the shade of every twig, then the lit wood of every twig
 * over it, so the shade shows only as the underside past the lit wood, and twigs that meet are one lit form with no
 * line where they join. Over a limb's own shade a twig keeps its whole lit width. With `tone`, one flat shape.
 */
export function paintTwigs(twigs: readonly Twig[], material: MaterialName, tone?: readonly number[]): ShapeNode[] {
  const fill = (c: readonly number[]) => new ShapeNode().fill(c[0], c[1], c[2], 255);
  if (!twigs.length) return [];
  if (tone) {
    const one = fill(tone);
    for (const t of twigs) band(one, t.samples, t.width, () => -1, () => 1 + twigShade, 0, 1, 0, steadily(t));
    return [one];
  }
  const dark = fill(palette[material].shade),
    lit = fill(palette[material].lit);
  for (const t of twigs) band(dark, t.samples, t.width, () => 0, () => 1 + twigShade, 0, 1, 0, steadily(t));
  for (const t of twigs) band(lit, t.samples, t.width, () => -1, () => 1, 0, 1, 0, steadily(t));
  return [dark, lit];
}
/** The edge point of a limb at a sample: `side` -1 the lit edge, 1 the shaded. */
const edgeOf = (s: SpineSample, width: (u: number) => number, side: number) => edgeAt(s, width(s.u), side);
/**
 * Fills the corner where a child limb's edge on `side` leaves its parent's outline, so the two read as one grown form:
 * a concave curve from the parent's edge to the child's, `reach` world pixels back along each from where they cross.
 * Appended to `shape`, which is painted in the tone both edges have there. Nothing when the edge never leaves.
 */
export function crotch(
  shape: ShapeNode,
  parent: readonly SpineSample[],
  parentWidth: (u: number) => number,
  child: readonly SpineSample[],
  childWidth: (u: number) => number,
  side: number,
  reach: number,
): void {
  const edge = child.map((s) => edgeOf(s, childWidth, side)),
    out = edge.findIndex((p, i) => i > 0 && !inLimb(parent, parentWidth, p) && inLimb(parent, parentWidth, edge[i - 1]));
  if (out < 0) return;
  // Where they cross, by halving between the last edge point inside and the first outside.
  let a = edge[out - 1],
    b = edge[out];
  for (let k = 0; k < 12; ++k) {
    const m = point((a.x + b.x) / 2, (a.y + b.y) / 2);
    if (inLimb(parent, parentWidth, m)) a = m;
    else b = m;
  }
  const cross = b,
    // Both sides follow the limbs' own edges a little within them, so no sliver of water is left where an edge bends.
    childRun: Point[] = [];
  let gone = 0,
    i = out;
  childRun.push(edgeOf(child[i], childWidth, side * 0.92));
  while (i + 1 < edge.length && gone < reach) {
    gone += Math.hypot(edge[i + 1].x - edge[i].x, edge[i + 1].y - edge[i].y);
    childRun.push(edgeOf(child[++i], childWidth, side * 0.92));
  }
  // The run ends on the edge itself, where the curve takes over along it.
  childRun[childRun.length - 1] = edge[i];
  // The parent's edge on the side the crossing lies, followed away from the child.
  const near = parent.reduce((best, s, k) => (Math.hypot(s.at.x - cross.x, s.at.y - cross.y) < Math.hypot(parent[best].at.x - cross.x, parent[best].at.y - cross.y) ? k : best), 0),
    n = under(parent[near].dir),
    face = (cross.x - parent[near].at.x) * n.x + (cross.y - parent[near].at.y) * n.y > 0 ? 1 : -1,
    walk = (step: number) => {
      const run: Point[] = [];
      let k = near,
        gone = 0;
      run.push(edgeOf(parent[k], parentWidth, face * 0.92));
      while (k + step >= 0 && k + step < parent.length && gone < reach * 1.3) {
        gone += Math.hypot(parent[k + step].at.x - parent[k].at.x, parent[k + step].at.y - parent[k].at.y);
        k += step;
        run.push(edgeOf(parent[k], parentWidth, face * 0.92));
      }
      run[run.length - 1] = edgeOf(parent[k], parentWidth, face);
      return run;
    },
    onChild = childRun[childRun.length - 1],
    ahead = walk(1),
    back = walk(-1),
    away = (run: Point[]) => Math.hypot(run[run.length - 1].x - onChild.x, run[run.length - 1].y - onChild.y),
    parentRun = away(ahead) > away(back) ? ahead : back,
    onParent = parentRun[parentRun.length - 1];
  // A gentle curve between the two, leaving each along its edge toward the corner. Wound as every outline of
  // branch-shape is, so it fills as one with the limb it is added to.
  const pull = 0.5,
    turn = (onParent.x - cross.x) * (onChild.y - cross.y) - (onChild.x - cross.x) * (onParent.y - cross.y),
    [first, second] = turn > 0 ? [parentRun, childRun] : [childRun, parentRun],
    from = first[first.length - 1],
    to = second[second.length - 1],
    // Along a run's last stretch toward the corner, as far as a share of the way to it.
    toward = (run: Point[]) => {
      const end = run[run.length - 1],
        prev = run.length > 1 ? run[run.length - 2] : cross,
        len = Math.hypot(prev.x - end.x, prev.y - end.y) || 1,
        k = (Math.hypot(cross.x - end.x, cross.y - end.y) * pull) / len;
      return point(end.x + (prev.x - end.x) * k, end.y + (prev.y - end.y) * k);
    },
    c1 = toward(first),
    c2 = toward(second);
  shape.moveTo(f32(cross.x), f32(cross.y));
  for (const p of first) shape.lineTo(f32(p.x), f32(p.y));
  shape.cubicTo(f32(c1.x), f32(c1.y), f32(c2.x), f32(c2.y), f32(to.x), f32(to.y));
  for (const p of [...second].reverse().slice(1)) shape.lineTo(f32(p.x), f32(p.y));
  shape.close();
}
/** Whether a point lies within a limb, with a margin. */
export function inLimb(samples: readonly SpineSample[], width: (u: number) => number, p: Point, margin = 0): boolean {
  return samples.some((s) => Math.hypot(p.x - s.at.x, p.y - s.at.y) < width(s.u) / 2 + margin);
}
/** The screen box of a limb. */
export function limbBox(samples: readonly SpineSample[], width: (u: number) => number): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const s of samples) {
    const r = width(s.u) * 0.6;
    x0 = Math.min(x0, s.at.x - r);
    x1 = Math.max(x1, s.at.x + r);
    y0 = Math.min(y0, s.at.y - r);
    y1 = Math.max(y1, s.at.y + r * 1.4);
  }
  return { x0, y0, x1, y1 };
}
