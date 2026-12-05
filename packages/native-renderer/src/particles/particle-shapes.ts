// The outlines a particle can take, baked once as closed loops of smooth cubic curves in the particle's own frame
// (pointing along +x, about one pixel to a unit unless the shape says otherwise). A loop is x0, y0 and then six
// numbers a curve (two control points and the end), the last curve ending where the loop began. Tips are sharp only
// where the thing is truly sharp (a shard's point, a leaf's ends, an arrow's head); everything else rounds. Every
// shape is flat: one fill a layer, a layer a tone.
import shapes from '../assets/fight-shapes.json';

/** One shape: its layers in drawing order, each a list of closed cubic loops. */
export interface ParticleShape {
  readonly layers: readonly (readonly Float32Array[])[];
  /** Variants of the same shape, chosen by the particle's seed (the shape itself is variant 0). */
  readonly variants: readonly ParticleShape[];
  /** The traced ink of each layer, for shapes cut from a sheet: `material` or `material.shade`. */
  readonly inks?: readonly string[];
}
const one = (...layers: Float32Array[][]): ParticleShape => ({ layers, variants: [] });
const varied = (make: (v: number) => ParticleShape, count: number): ParticleShape => {
  const first = make(0);
  return { ...first, variants: Array.from({ length: count }, (_, v) => make(v)) };
};
/** A small stable hash in [0, 1) for baking variants. */
function bake(seed: number, i: number): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(i + 1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
/** A loop given as cubics already (x0, y0, then six numbers a curve), scaled by `k`. */
const cubics = (points: readonly number[], k = 1): Float32Array => Float32Array.from(points, (v) => v * k);
/**
 * A smooth closed loop through `points` (x, y pairs): a Catmull-Rom spline turned into cubics, one a point. A corner
 * listed in `sharp` keeps its point (the curve leaves it straight toward its neighbours); `tension` under 1 rounds less.
 */
export function smoothLoop(points: readonly number[], sharp: readonly number[] = [], tension = 1): Float32Array {
  const n = points.length / 2,
    out = new Float32Array(2 + n * 6),
    x = (i: number) => points[((i + n) % n) * 2],
    y = (i: number) => points[((i + n) % n) * 2 + 1],
    pointed = (i: number) => sharp.includes((i + n) % n);
  out[0] = x(0);
  out[1] = y(0);
  for (let i = 0; i < n; i++) {
    const k = 2 + i * 6,
      t = tension / 6;
    // Leaving a sharp corner the curve heads straight for the next point; else along the line through its neighbours.
    out[k] = pointed(i) ? x(i) + (x(i + 1) - x(i)) / 3 : x(i) + (x(i + 1) - x(i - 1)) * t;
    out[k + 1] = pointed(i) ? y(i) + (y(i + 1) - y(i)) / 3 : y(i) + (y(i + 1) - y(i - 1)) * t;
    out[k + 2] = pointed(i + 1) ? x(i + 1) - (x(i + 1) - x(i)) / 3 : x(i + 1) - (x(i + 2) - x(i)) * t;
    out[k + 3] = pointed(i + 1) ? y(i + 1) - (y(i + 1) - y(i)) / 3 : y(i + 1) - (y(i + 2) - y(i)) * t;
    out[k + 4] = x(i + 1);
    out[k + 5] = y(i + 1);
  }
  return out;
}
/** An ellipse of four cubics (radii rx, ry about cx, cy), turning the other way with `reverse` (a hole). */
function ellipse(rx: number, ry: number, cx = 0, cy = 0, reverse = false): Float32Array {
  const k = 0.5523,
    s = reverse ? -1 : 1;
  return Float32Array.from([
    cx + rx, cy,
    cx + rx, cy + s * ry * k, cx + rx * k, cy + s * ry, cx, cy + s * ry,
    cx - rx * k, cy + s * ry, cx - rx, cy + s * ry * k, cx - rx, cy,
    cx - rx, cy - s * ry * k, cx - rx * k, cy - s * ry, cx, cy - s * ry,
    cx + rx * k, cy - s * ry, cx + rx, cy - s * ry * k, cx + rx, cy,
  ]);
}
/** A lens along x from x0 to x1 with sharp tips, `w` its half width at the belly (a leaf, a mote, a sliver). */
const lens = (x0: number, x1: number, w: number, y = 0): Float32Array => {
  const a = x0 + (x1 - x0) * 0.325,
    b = x0 + (x1 - x0) * 0.675,
    h = w * 1.33;
  return Float32Array.from([x0, y, a, y - h, b, y - h, x1, y, b, y + h, a, y + h, x0, y]);
};
/** A faceted shard pointing along +x, one unit long from its middle: a sharp point, a rounded back. */
const shard = (v: number) => {
  const a = 0.35 + bake(v, 1) * 0.3,
    b = 0.25 + bake(v, 2) * 0.3;
  return one([smoothLoop([1, 0, -0.25, -a, -0.5, 0.05, -0.2, b], [0], 0.8)]);
};
/** A bolt (the cards of Thor and Heimdall): a broad flat head narrowing in one kink to a sharp point at +x; a dark rim,
 * its body and a pale core, one layer each. */
const boltLine = [-1, -0.34, -0.1, -0.22, 0.12, -0.36, 1, 0, 0.18, 0.14, -0.02, 0.02, -1, 0.3];
/** The bolt's outline drawn narrower about its spine and a little short of its point, for its inner tones. */
const boltInset = (wide: number, along: number, shift: number) =>
  boltLine.map((v, i) => (i % 2 ? v * wide + shift : v * along - (1 - along) * 0.2));
const bolt = () => one(
  [smoothLoop(boltLine, [3, 5, 2], 0.6)],
  [smoothLoop(boltInset(0.62, 0.86, 0), [3, 5, 2], 0.6)],
  [smoothLoop(boltInset(0.26, 0.7, -0.05), [3, 5, 2], 0.6)],
);
/**
 * Chain lightning (the user, 2026-12-02, of a first filled wedge: "it looks like an earthworm"): an angular bolt along
 * x from -1 to 1, straight steps between nine sharp kinks drawn from the variant's seed, its width swelling in the
 * middle and pinched at both ends, three short forks off the main line, a gilt body and a thin pale core. Polygons,
 * every corner sharp: lightning is truly sharp.
 */
const boltRules = { body: 0.065, core: 0.024 };
function jagged(v: number, salt: number, steps: number, amp: number): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, x = -1 + 2 * t + (i && i < steps ? (bake(v + salt, i) - 0.5) * (1.2 / steps) : 0),
      y = i && i < steps ? (bake(v + salt, i + 40) - 0.5) * 2 * amp : 0;
    pts.push([x, y]);
  }
  return pts;
}
/** A ribbon round a polyline: `w` the half width at its middle, pinched to a fifth at both ends. */
function ribbon(line: number[][], w: number, pinch = 0.2): Float32Array {
  const top: number[] = [], bottom: number[] = [], n = line.length - 1;
  line.forEach(([x, y], i) => {
    const t = i / n, half = w * (pinch + (1 - pinch) * Math.sin(Math.PI * t));
    top.push(x, y - half);
    bottom.unshift(x, y + half);
  });
  const pts = [...top, ...bottom];
  return smoothLoop(pts, Array.from({ length: pts.length / 2 }, (_, i) => i), 0);
}
function fork(line: number[][], v: number, k: number, salt: number): number[][] {
  const at = line[k], up = bake(v + salt, 3) < 0.5 ? -1 : 1, a = up * (0.45 + 0.4 * bake(v + salt, 4)),
    len = 0.22 + 0.18 * bake(v + salt, 5), mid = [at[0] + Math.cos(a) * len * 0.5, at[1] + Math.sin(a) * len * 0.5 + up * 0.04];
  return [at, mid, [at[0] + Math.cos(a * 0.7) * len, at[1] + Math.sin(a * 0.7) * len]];
}
const chainBolt = (v: number): ParticleShape => {
  const r = boltRules, main = jagged(v, 900, 9, 0.11), body = r.body * 0.75,
    forks = [2, 5, 7].map((k, i) => fork(main, v, k, 70 + i * 9));
  return one([ribbon(main, body), ...forks.map((f) => ribbon(f, body * 0.55, 0.15))], [ribbon(main, r.core)]);
};
/**
 * An icicle thrown by an ice mage (the user, 2026-12-03: "Ice: debuff / icicle"): a long faceted shard along x from -1
 * to its point at 1. Ice is truly sharp, so its facet corners are: the whole in shade, the upper facet lit toward the
 * light and a thin pale glint along it.
 */
const icicle = (v: number): ParticleShape => {
  const back = 0.92 + bake(v + 210, 1) * 0.12, w = 0.3 + bake(v + 210, 2) * 0.06;
  return one(
    [smoothLoop([1, 0, 0.34, -w, -0.55, -w * 1.1, -back, -w * 0.45, -back, w * 0.3, -0.6, w * 1.05, 0.34, w * 0.9], [0, 1, 2, 5, 6], 0.5)],
    [smoothLoop([1, 0, 0.34, -w, -0.55, -w * 1.1, -back * 0.95, -w * 0.4, -0.45, -w * 0.05, 0.36, -w * 0.08], [0, 1, 2, 3, 4, 5], 0)],
    [lens(-0.25, 0.62, 0.035, -w * 0.52)],
  );
};
/**
 * A fireball flying along +x (the user, 2026-12-03: "Fire: damage over time (burning) / fireball"), after the look
 * guide's teardrop with tongues: a round front of radius one and three tongues trailing behind it, long, short, long,
 * their tips the only sharp points. Three layers: the dark of the flame a little larger and lower-right, its body, and
 * a smaller pale core moved forward.
 */
const fireball = (v: number): ParticleShape => {
  const loop = (k: number, dx: number, dy: number, salt: number) => {
    const j = (i: number) => (bake(v + salt, i) - 0.5) * 0.35,
      pts = [
        -0.09, -1, 0.64, -0.77, 1, 0, 0.64, 0.77, -0.09, 1,
        -0.78, 0.82, -2.35 + j(1), 0.48 + j(2) * 0.3, -1.18, 0.24, -1.55 + j(3), 0.02, -1.18, -0.22, -2.45 + j(4), -0.46 + j(5) * 0.3, -0.78, -0.82,
      ];
    return smoothLoop(pts.map((n, i) => n * k + (i % 2 ? dy : dx)), [6, 8, 10], 0.9);
  };
  return one([loop(1.14, -0.12, 0.12, 220)], [loop(1, 0, 0, 221)], [loop(0.5, 0.28, -0.08, 222)]);
};
/** A raven's feather in flight: a sharp flat vane with its quill, pointing along +x. */
const feather = () => one(
  [smoothLoop([4.2, 0, 1.5, -1.1, -2.4, -0.8, -3.6, 0, -2.4, 0.7, 1.5, 0.9], [0, 3], 0.8)],
  [smoothLoop([4, 0, 0, -0.18, -4.6, 0, 0, 0.18], [0, 2], 0.6)],
);
/**
 * A fallen tree child's soul rising to Valhalla: a round head over narrow shoulders, the body tapering to a point
 * below; +x is up, its lit side (layer 1) toward -y, which the upward turn lays on screen-left. About 11 px long.
 */
const soul = () => one(
  [smoothLoop([5.4, 0, 4.3, 1.7, 2.7, 1, 1.9, 2.3, -1.6, 1.6, -7.2, 0.7, -2.2, -1.5, 1.9, -2.3, 2.7, -1, 4.3, -1.7], [5], 0.85)],
  [smoothLoop([5.1, -0.3, 4.1, 1, 2.7, 0.4, 1.8, 1.2, -1.6, 0.8, -6.4, 0.5, -2.1, -1.2, 1.7, -1.9, 2.6, -0.9, 4.1, -1.5], [5], 0.85)],
);
/** A rune stone (2026-12-02: "Runes → rune stones"): a small upright stone, its shaded side and its sign cut in it, in
 * pixels, foot on y = 0. A sign is a few strokes of the Elder Futhark, each a filled bar, never a line. */
const runeSigns: Record<string, readonly (readonly number[])[]> = {
  uruz: [[-2, -11, -2, -2], [-2, -11, 2, -8.5], [2, -8.5, 2, -2]],
  ansuz: [[-1.6, -11, -1.6, -2], [-1.6, -11, 2, -8.4], [-1.6, -8, 2, -5.4]],
  tiwaz: [[0, -11, 0, -2], [0, -11, -2.6, -7.8], [0, -11, 2.6, -7.8]],
  sowilo: [[1.8, -11, -1.6, -7.6], [-1.6, -7.6, 1.6, -5.4], [1.6, -5.4, -1.8, -2]],
  raidho: [[-1.8, -11, -1.8, -2], [-1.8, -11, 1.8, -8.6], [1.8, -8.6, -1.8, -6.4], [-1.8, -6.4, 2, -2]],
  fehu: [[-1.6, -11, -1.6, -2], [-1.6, -7.4, 2.2, -10.4], [-1.6, -4.6, 2.2, -7.6]],
};
const bar = (x0: number, y0: number, x1: number, y1: number, w = 0.65): Float32Array => {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1, nx = (-(y1 - y0) / len) * w, ny = ((x1 - x0) / len) * w;
  return smoothLoop([x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny], [0, 1, 2, 3], 0);
};
const runeStone = (sign: string) => one(
  [smoothLoop([-4.6, 0, -5, -8, -3.4, -12.6, 0.6, -13.6, 4, -11, 4.8, -4, 4.4, 0], [0, 6], 0.8)],
  [smoothLoop([3, -12, 4, -11, 4.8, -4, 4.4, 0, 2.8, 0, 3.4, -6], [3, 4], 0.8)],
  runeSigns[sign].map(([x0, y0, x1, y1]) => bar(x0, y0, x1, y1)),
);
/** A rock standing on y = 0: rounded facets on a flat foot. */
const rock = (v: number) => {
  const t = (i: number) => 0.75 + bake(v + 11, i) * 0.5;
  return one([smoothLoop([-t(1), 0, -0.7 * t(2), -0.9 * t(3), 0.1, -1.5 * t(4), 0.8 * t(5), -0.8 * t(6), t(7), 0], [0, 4], 0.75)]);
};
/**
 * A puff of smoke or dust: one uneven swell, wider than tall, flatter underneath. Its outline rises and falls in a
 * few long waves of its own (six points of a spline), never in a row of round lobes.
 */
const puff = (v: number) => {
  const pts: number[] = [],
    corners = 6,
    p1 = bake(v + 30, 1) * Math.PI * 2,
    p2 = bake(v + 30, 2) * Math.PI * 2;
  for (let i = 0; i < corners; i++) {
    const a = (i / corners) * Math.PI * 2 + 0.3,
      swell = 1 + 0.14 * Math.sin(2 * a + p1) + 0.08 * Math.sin(3 * a + p2),
      y = Math.sin(a) * 0.62 * swell;
    pts.push(Math.cos(a) * swell, y > 0 ? y * 0.5 : y);
  }
  return one([smoothLoop(pts, [], 1.1)]);
};
/**
 * A small kick of dust or earth, low on the ground: an uneven swell in its shade, and its lit top over it toward the
 * light on the screen's left, as every two-tone form has it. One unit across from its middle.
 */
const kick = (v: number) => {
  const swell = (rx: number, ry: number, cx: number, cy: number, salt: number) => {
    const pts: number[] = [],
      p1 = bake(v + salt, 1) * Math.PI * 2;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4,
        r = 1 + 0.16 * Math.sin(2 * a + p1);
      pts.push(cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r * (Math.sin(a) > 0 ? 0.6 : 1));
    }
    return smoothLoop(pts, [], 1.1);
  };
  return one([swell(1, 0.52, 0, 0, 160)], [swell(0.62, 0.32, -0.22, -0.16, 161)]);
};
/** A loose leaf as the trees shed it: a face and its darker fold (`drawLeaf`), seven units long. */
const fallenLeaf = () =>
  one(
    [cubics([-3.5, 0.3, -1.8, -1.7, 0.4, -1.9, 3.6, -0.4, 1.4, 0.4, -0.6, 2.3, -3.5, 0.3])],
    [cubics([-3.5, 0.3, -1.5, 0.7, 1.2, -0.3, 3.6, -0.4, 1.4, 0.4, -0.6, 2.3, -3.5, 0.3])],
  );
/** A thin rising wisp of smoke, twenty units tall from its foot (the hearth's own). */
const wisp = () =>
  one([cubics([-3, 0, -8, -3, -6, -8, -2, -11, 2, -14, 2, -17, 0, -20, 7, -17, 8, -11, 3, -7, -1, -4, 1, -2, 3, 0, 1, 1, -1, 1, -3, 0])]);
/** A faceted stone chip: its lit face and its shaded underside, rounded but for its point. */
const facet = (v: number) => {
  const tip = 1.1 + bake(v + 70, 0);
  return one(
    [smoothLoop([-1.5, 0, -0.55, -1.15, tip, -0.35, 0.6, 0.95, -0.9, 0.65], [2], 0.7)],
    [smoothLoop([-1.5, 0, 0.15, 0.15, tip, -0.35, 0.6, 0.95, -0.9, 0.65], [2], 0.7)],
  );
};
/** A splinter of wood: a sliver with one sharp end. */
const splinter = () => one([smoothLoop([-0.5, -0.4, 1.3, -0.8, 0.7, 0.5], [1], 0.8)]);
/** A fleck of a wall's or a road's earth. */
const fleck = () => one([smoothLoop([-0.9, -0.25, 0.2, -0.7, 1, 0.1, -0.4, 0.7], [], 0.9)]);
/** A straight-sided box from (x0, -h) to (x1, h), as one closed loop of straight cubics with square corners. */
const box = (x0: number, x1: number, h: number): Float32Array => {
  const edge = (ax: number, ay: number, bx: number, by: number) => [ax + (bx - ax) / 3, ay + (by - ay) / 3, ax + ((bx - ax) * 2) / 3, ay + ((by - ay) * 2) / 3, bx, by];
  return Float32Array.from([x0, -h, ...edge(x0, -h, x1, -h), ...edge(x1, -h, x1, h), ...edge(x1, h, x0, h), ...edge(x0, h, x0, -h)]);
};
/**
 * An arrow in flight, in pixels at zoom 1 (three quarters of a tree child long), pointing along +x with its middle
 * at the origin: the shaft, a straight rod (the user, 2026-12-03: "make the arrow's body a rectangle"), then the head
 * and the fletching (its pale streak is a trail drawn from its own arc).
 */
const arrow = (): ParticleShape => ({
  layers: [
    [box(-4.6, 4.2, 0.36)],
    [
      smoothLoop([6.4, 0, 3.6, -1.05, 4.1, 0, 3.6, 1.05], [0, 1, 3], 0.8),
      smoothLoop([-2.6, 0, -4.9, -1.5, -4.2, 0, -4.9, 1.5], [1, 3], 0.8),
    ],
  ],
  variants: [],
});
/** A teardrop shot, its round head at the origin pointing along +x, with two thin slivers trailing it and a core. */
const teardrop = (): ParticleShape => ({
  layers: [
    [lens(-5.2, -1.2, 0.2, 0.85), lens(-5.2, -1.2, 0.2, -0.85)],
    [cubics([1, 0, 1, 0.75, -0.2, 0.9, -1, 0.4, -1.8, 0.15, -2.8, 0.05, -3.4, 0, -2.8, -0.05, -1.8, -0.15, -1, -0.4, -0.2, -0.9, 1, -0.75, 1, 0])],
    [ellipse(0.5, 0.36, 0.05, 0)],
  ],
  variants: [],
});
/** A burst: sharp points with curved hollows between them, one unit across from its middle (an impact). */
const burst = (v: number): ParticleShape => {
  const points = 7,
    turn = bake(v + 90, 0) * Math.PI,
    out: number[] = [];
  const tip = (i: number) => {
    const a = turn + (i / points) * Math.PI * 2,
      r = i % 2 ? 0.7 : 0.92 + 0.1 * bake(v + 92, i);
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const [x0, y0] = tip(0);
  out.push(x0, y0);
  for (let i = 0; i < points; i++) {
    const [ax, ay] = tip(i),
      [bx, by] = tip(i + 1),
      // The hollow between two points bows in toward the middle.
      mid = turn + ((i + 0.5) / points) * Math.PI * 2,
      inner = 0.36 + 0.06 * bake(v + 91, i),
      mx = Math.cos(mid) * inner,
      my = Math.sin(mid) * inner;
    out.push(ax + (mx - ax) * 0.8, ay + (my - ay) * 0.8, bx + (mx - bx) * 0.8, by + (my - by) * 0.8, bx, by);
  }
  return one([Float32Array.from(out)]);
};
/**
 * What a monster of the thought leaves on the ground until Odin draws it in: a low patch of ash with smooth uneven
 * edges (a few long waves, never points) and a smaller patch of rime lying on it off its middle. One unit across,
 * pressed to the ground.
 */
const ashMark = (v: number): ParticleShape => {
  const patch = (rx: number, cx: number, cy: number, salt: number) => {
    const pts: number[] = [],
      corners = 7,
      p1 = bake(v + salt, 1) * Math.PI * 2,
      p2 = bake(v + salt, 2) * Math.PI * 2;
    for (let i = 0; i < corners; i++) {
      const a = (i / corners) * Math.PI * 2,
        r = rx * (1 + 0.16 * Math.sin(2 * a + p1) + 0.09 * Math.sin(3 * a + p2));
      pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.45);
    }
    return smoothLoop(pts);
  };
  return one([patch(1, 0, 0, 140)], [patch(0.42, 0.25 * (bake(v + 141, 3) - 0.5), -0.06, 142)]);
};
/**
 * Earth scraped bare by a boss's dash: a flat patch lying in the ground along +x, one unit long from -0.5 to 0.5 and
 * a unit across at its widest (the caller's aspect makes it narrow), its edges swelling unevenly in a few long waves
 * and its ends rounded; its second tone a shallow rut along its far side.
 */
const gouge = (v: number): ParticleShape => {
  const edge = (n: number, salt: number, fat: number) => {
    const top: number[] = [], bottom: number[] = [];
    for (let i = 0; i <= n; i++) {
      const x = -0.5 + i / n, body = Math.pow(Math.sin(Math.PI * (0.04 + 0.92 * (i / n))), 0.3),
        wave = (k: number) => 1 + 0.2 * Math.sin(7 * x + bake(v + salt, k) * 6.3) + 0.14 * Math.sin(15 * x + bake(v + salt, k + 2) * 6.3);
      top.push(x, -0.5 * fat * body * wave(1));
      bottom.push(x, 0.5 * fat * body * wave(2));
    }
    const pts: number[] = [];
    for (let i = 0; i <= n; i++) pts.push(top[2 * i], top[2 * i + 1]);
    for (let i = n - 1; i >= 1; i--) pts.push(bottom[2 * i], bottom[2 * i + 1]);
    return pts;
  };
  const rut = edge(6, 230, 0.3).map((c, i) => (i % 2 ? c - 0.14 : c * (0.6 + 0.15 * bake(v + 231, 1)) - 0.05));
  return one([smoothLoop(edge(8, 220, 1))], [smoothLoop(rut)]);
};
/**
 * A stain on the ground where a boss's blow struck: one uneven patch a unit across, pressed to the ground's slant (half
 * as tall as wide), and its second tone a smaller patch lying on it toward the light on the screen's left.
 */
const stain = (v: number): ParticleShape => {
  const patch = (r0: number, cx: number, cy: number, salt: number) => {
    const pts: number[] = [],
      corners = 9,
      p1 = bake(v + salt, 1) * Math.PI * 2,
      p2 = bake(v + salt, 2) * Math.PI * 2;
    for (let i = 0; i < corners; i++) {
      const a = (i / corners) * Math.PI * 2,
        r = r0 * (1 + 0.07 * Math.sin(2 * a + p1) + 0.05 * Math.sin(3 * a + p2));
      pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.5);
    }
    return smoothLoop(pts);
  };
  return one([patch(1, 0, 0, 170)], [patch(0.62, -0.14, -0.06, 171)]);
};
/**
 * A crack running out from where a blow struck, along +x from its root at the origin to its sharp end at 1: a wedge
 * that narrows with one bend, its near edge lit (the second tone lies inside the first, so they read as one form).
 */
const crack = (v: number): ParticleShape => {
  const bend = (bake(v + 180, 1) - 0.5) * 0.09,
    w = 0.045 + bake(v + 180, 2) * 0.02;
  return one(
    [smoothLoop([0, -w, 0.45, bend - w * 0.55, 1, bend * 0.4, 0.45, bend + w * 0.55, 0, w], [2], 0.75)],
    [smoothLoop([0.04, w * 0.1, 0.45, bend + w * 0.12, 0.86, bend * 0.45, 0.45, bend + w * 0.55, 0.04, w * 0.85], [2], 0.75)],
  );
};
/**
 * A tongue of flame standing on its foot at the origin, a unit tall: an outer flame with two tips that lick up, and its
 * pale core, after the campfire's own (`poseHearth`). Only the tips are sharp.
 */
const tongue = (v: number): ParticleShape => {
  const lean = (bake(v + 190, 1) - 0.5) * 0.16,
    tall = 0.82 + bake(v + 190, 2) * 0.18;
  return one(
    [smoothLoop([-0.3, 0, -0.26, -0.42, -0.06 + lean, -tall * 0.82, 0.04 + lean * 0.5, -0.56, 0.12 + lean, -tall, 0.3, -0.36, 0.3, 0], [2, 4], 0.85)],
    [smoothLoop([-0.15, 0, -0.13, -0.24, 0.02 + lean * 0.6, -tall * 0.55, 0.15, -0.2, 0.15, 0], [2], 0.85)],
  );
};
/**
 * Ice jutting up out of the ground behind a frost runner: a tall spike between two lesser ones leaning out, standing on
 * y = 0, about a unit tall. Ice is truly sharp, so every corner is. The whole in shade, each spike's left face lit.
 */
const iceSpike = (v: number): ParticleShape => {
  const lean = (bake(v + 230, 1) - 0.5) * 0.18,
    tall = 0.85 + bake(v + 230, 2) * 0.15,
    side = 0.5 + bake(v + 230, 3) * 0.18,
    spikes: [number, number, number, number][] = [
      [-0.24, 0.12, tall * side, -0.2 + lean * 0.5],
      [0.25, 0.11, tall * side * 0.85, 0.18 + lean * 0.5],
      [0, 0.17, tall, lean],
    ],
    whole = (x: number, w: number, h: number, l: number) => smoothLoop([x - w, 0, x + l, -h, x + w, 0], [0, 1, 2], 0),
    lit = (x: number, w: number, h: number, l: number) => smoothLoop([x - w, 0, x + l, -h, x + l * 0.4 - w * 0.15, 0], [0, 1, 2], 0);
  return one(spikes.map(([x, w, h, l]) => whole(x, w, h, l)), spikes.map(([x, w, h, l]) => lit(x, w, h, l)));
};
// ---- The resources' icons: one silhouette each in a 24-unit box about the origin, its lit face and its shade, the same
// cubics drawn by the inventory (`resource-icons.ts`) and flown by the magnet (`resource-magnet.ts`). ----
/** A polygon whose corners are rounded a little: low tension, no corner left sharp. */
const soft = (points: readonly number[], tension = 0.35): Float32Array => smoothLoop(points, [], tension);
/** A log lying across, its round end to the right: the body, and the cut face in shade. */
const logBody = (x: number, y: number): Float32Array => soft([x - 7.5, y - 3.4, x + 5, y - 3.4, x + 5, y + 3.4, x - 7.5, y + 3.4], 0.55);
/** Two logs, one behind the other: wood. */
const iconLog = () =>
  one([logBody(-1.5, -3.6), logBody(1.5, 3.6)], [ellipse(2.1, 3.4, 3.5, -3.6), ellipse(2.1, 3.4, 6.5, 3.6)]);
/** A broken rock: its faces, the right and lower one in shade. */
const iconRock = () =>
  one([soft([-9.5, 5.5, -7, -3.5, -1, -8.5, 6.5, -6, 9.5, 3, 3, 8.5])], [soft([1.5, -0.5, 6.5, -6, 9.5, 3, 3, 8.5, -1.5, 4.5])]);
/** A bone across, knobbed at both ends; its lower knobs in shade. */
const iconBone = () =>
  one(
    [soft([-6.5, -5.5, 5.5, 3.5, 4, 5.5, -8, -3.5], 0.3), ellipse(2.4, 2.4, -8.5, -6), ellipse(2.4, 2.4, -6, -2.3), ellipse(2.4, 2.4, 6, 6), ellipse(2.4, 2.4, 8.5, 2.3)],
    [ellipse(2.4, 2.4, -6, -2.3), ellipse(2.4, 2.4, 6, 6)],
  );
/** A stretched pelt: four legs and a neck; its inner side in shade. */
const iconHide = () =>
  one(
    [smoothLoop([0, -9.5, 2.5, -6.5, 8.5, -8, 6.5, -2, 7.5, 6.5, 2.5, 5.5, 0, 9.5, -2.5, 5.5, -7.5, 6.5, -6.5, -2, -8.5, -8, -2.5, -6.5], [], 0.8)],
    [smoothLoop([0, -5, 3.5, -2.5, 3.5, 3, 0, 5, -3.5, 3, -3.5, -2.5], [], 0.9)],
  );
/** A loaf: its crust in shade underneath and along a scored line. */
const iconLoaf = () =>
  one([smoothLoop([-9, 5, -8, -2, -3, -6.5, 3, -6.5, 8, -2, 9, 5], [0, 5], 0.9)], [soft([-9, 5, -8.6, 2.2, 8.6, 2.2, 9, 5], 0.4), soft([-3.5, -4.5, 2.5, -1, 1.8, 0, -4.2, -3.5], 0.4)]);
/** A drop of water: its right side in shade. */
const iconDrop = () =>
  one([smoothLoop([0, -10, 6.5, 2, 4.8, 7.6, 0, 9.5, -4.8, 7.6, -6.5, 2], [0], 0.9)], [smoothLoop([0, -10, 6.5, 2, 4.8, 7.6, 0, 9.5, 2.2, 4, 2.4, -2], [0], 0.9)]);
/** Two boards stacked, their ends in shade. */
const iconPlanks = () =>
  one([soft([-9.5, -5.5, 6.5, -5.5, 6.5, -1, -9.5, -1]), soft([-6.5, 1.5, 9.5, 1.5, 9.5, 6, -6.5, 6])], [soft([4.8, -5.5, 6.5, -5.5, 6.5, -1, 4.8, -1]), soft([7.8, 1.5, 9.5, 1.5, 9.5, 6, 7.8, 6])]);
/** A cut block seen from above at a slant: its top and left face lit, its right face in shade. */
const iconBlock = () =>
  one([soft([0, -9, 9, -4.5, 9, 5, 0, 9.5, -9, 5, -9, -4.5], 0.25)], [soft([0, 0.5, 9, -4.5, 9, 5, 0, 9.5], 0.25)]);
/** An ingot: its top lit, its sloped side in shade. */
const iconIngot = () =>
  one([soft([-9.5, 6.5, -6, -4, 6, -4, 9.5, 6.5], 0.25)], [soft([-9.5, 6.5, -8, 2, 8, 2, 9.5, 6.5], 0.25)]);
/** A coin: its face, the rim's lower side in shade. */
const iconCoin = () => one([ellipse(8.5, 8.5)], [smoothLoop([-8.5, 0, 0, 8.5, 8.5, 0, 0, 5.8], [], 1)]);
/** A crystal standing: its left face lit, its right face in shade. */
const iconCrystal = () => one([soft([0, -10, 6.5, -2.5, 0, 10, -6.5, -2.5], 0.2)], [soft([0, -10, 6.5, -2.5, 0, 10], 0.2)]);
type Cut = { ink: string; loops: number[][] };
/** A shape cut from Codex's traced effect sheet, in sheet pixels, its cubics as traced. */
function traced(name: keyof typeof shapes): ParticleShape {
  const cut = (shapes as Record<string, Cut>)[name];
  return { layers: [cut.loops.map((l) => cubics(l))], variants: [], inks: [cut.ink] };
}

/** A note of a skald's song: a round head, its stem and a flag, one flat form standing upright, about two units tall. */
const note = () => one([
  ellipse(0.42, 0.32, -0.2, 0.62),
  smoothLoop([0.1, 0.6, 0.1, -1.05, 0.26, -1.05, 0.26, 0.6], [0, 1, 2, 3], 0),
  smoothLoop([0.18, -1.05, 0.72, -0.62, 0.66, -0.12, 0.5, -0.42, 0.18, -0.68], [0], 0.8),
]);

export const particleShapes = {
  /** Nothing of its own: a particle that only draws its trail. */
  none: { layers: [], variants: [] } as ParticleShape,
  dot: one([ellipse(1, 1)]),
  /** A dot for what is two pixels across: the same circle. */
  speck: one([ellipse(1, 1)]),
  /** A gem: sharp at its two ends, its sides bowed. */
  diamond: one([smoothLoop([1, 0, 0, -0.6, -1, 0, 0, 0.6], [0, 2], 0.7)]),
  shard: varied(shard, 6),
  rock: varied(rock, 4),
  puff: varied(puff, 4),
  /** A lens with sharp tips along x, one unit long: a leaf, a petal or a mote. */
  lens: one([lens(-0.5, 0.5, 0.25)]),
  fallenLeaf: fallenLeaf(),
  wisp: wisp(),
  facet: varied(facet, 4),
  splinter: splinter(),
  iconLog: iconLog(),
  iconRock: iconRock(),
  iconBone: iconBone(),
  iconHide: iconHide(),
  iconLoaf: iconLoaf(),
  iconDrop: iconDrop(),
  iconPlanks: iconPlanks(),
  iconBlock: iconBlock(),
  iconIngot: iconIngot(),
  iconCoin: iconCoin(),
  iconCrystal: iconCrystal(),
  fleck: fleck(),
  arrow: arrow(),
  teardrop: teardrop(),
  boltCrisp: varied(chainBolt, 6),
  bolt: bolt(),
  feather: feather(),
  soul: soul(),
  icicle: varied(icicle, 4),
  fireball: varied(fireball, 4),
  note: note(),
  runeUruz: runeStone('uruz'),
  runeAnsuz: runeStone('ansuz'),
  runeTiwaz: runeStone('tiwaz'),
  runeSowilo: runeStone('sowilo'),
  runeRaidho: runeStone('raidho'),
  runeFehu: runeStone('fehu'),
  burst: varied(burst, 4),
  kick: varied(kick, 4),
  ashMark: varied(ashMark, 4),
  gouge: varied(gouge, 4),
  stain: varied(stain, 4),
  crack: varied(crack, 4),
  tongue: varied(tongue, 4),
  iceSpike: varied(iceSpike, 4),
  woodChipA: traced('woodChipA'),
  woodChipB: traced('woodChipB'),
  barkChipA: traced('barkChipA'),
  barkChipB: traced('barkChipB'),
  coldChipA: traced('coldChipA'),
  coldChipB: traced('coldChipB'),
  rimeChipA: traced('rimeChipA'),
  rimeChipB: traced('rimeChipB'),
  earthChipA: traced('earthChipA'),
  earthChipB: traced('earthChipB'),
  earthScoop: traced('earthScoop'),
} satisfies Record<string, ParticleShape>;
export type ShapeName = keyof typeof particleShapes;
export const shapeNames = Object.keys(particleShapes) as ShapeName[];

/** The variant a seed picks. */
export function variantOf(shape: ParticleShape, seed: number): ParticleShape {
  return shape.variants.length ? shape.variants[seed % shape.variants.length] : shape;
}
