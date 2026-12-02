// The parts every creature of Ymir's thought is assembled from: a void-dark lump, a limb, the pale brow with its
// cleft (the family's sign), a crest fin for rank and a rime blade. Flat fills in the palette's materials.
import { lit, shade } from '../../content/src/midgard-palette';
import { ShapeNode, type Rgb } from './paint';
import parts from './assets/thought-born.json';

export const thought = {
  /** The dark of the body; `deep` is the far side, a tone off it. */
  body: shade('void') as Rgb,
  deep: lit('void') as Rgb,
  brow: lit('rime') as Rgb,
  browShade: shade('rime') as Rgb,
  crest: lit('rimeCrest') as Rgb,
  crestShade: shade('rimeCrest') as Rgb,
  bone: lit('bone') as Rgb,
};
/** A point of an outline; a third value of 1 keeps it a corner. */
export type Knot = readonly [x: number, y: number, corner?: number];

/** Adds one closed outline through `knots` as smooth cubics; corners stay sharp. */
export function appendLump(shape: ShapeNode, knots: readonly Knot[]): ShapeNode {
  const n = knots.length,
    at = (i: number) => knots[((i % n) + n) % n];
  shape.moveTo(knots[0][0], knots[0][1]);
  for (let i = 0; i < n; i++) {
    const a = at(i),
      b = at(i + 1),
      before = at(i - 1),
      after = at(i + 2),
      k = 1 / 6;
    shape.cubicTo(
      a[2] ? a[0] : a[0] + (b[0] - before[0]) * k,
      a[2] ? a[1] : a[1] + (b[1] - before[1]) * k,
      b[2] ? b[0] : b[0] - (after[0] - a[0]) * k,
      b[2] ? b[1] : b[1] - (after[1] - a[1]) * k,
      b[0],
      b[1],
    );
  }
  return shape.close();
}
/** One or more smooth lumps in one colour, as one paint. */
export function lump(color: Rgb, ...outlines: readonly (readonly Knot[])[]): ShapeNode {
  const shape = new ShapeNode().fill(color[0], color[1], color[2], 255);
  for (const outline of outlines) appendLump(shape, outline);
  return shape;
}
const placed = (knots: readonly Knot[], x: number, y: number, w: number, h: number): Knot[] =>
  knots.map(([u, v, corner]) => [x + u * w, y + v * h, corner]);

const browOutline: readonly Knot[] = [
  [-0.95, 0.1],
  [-0.85, -0.55],
  [-0.38, -0.9, 1],
  [0.2, -0.2, 1],
  [-0.06, -0.98, 1],
  [0.55, -0.72],
  [1.05, -0.05],
  [0.95, 0.4, 1],
  [0.45, 0.12],
  [-0.3, 0.25],
];
const browPlane: readonly Knot[] = [
  [-0.95, 0.1],
  [-0.86, -0.56],
  [-0.38, -0.9, 1],
  [-0.5, -0.42],
  [-0.72, 0, 1],
];
/**
 * The sign: a pale brow overhanging forward (+x), split by a cleft open at its top. It lies over a dark head, which
 * shows through the cleft. `w` is half its length and `h` its height about (`x`, `y`).
 */
export const brow = (x: number, y: number, w: number, h: number, color: Rgb = thought.brow): ShapeNode =>
  lump(color, placed(browOutline, x, y, w, h));
/** The rimed top plane at the back of a brow. */
export const browRime = (x: number, y: number, w: number, h: number): ShapeNode =>
  lump(thought.crest, placed(browPlane, x, y, w, h));

type Traced = Record<string, Record<string, { ink: string; loops: number[][][] }>>;
const inkOf: Record<string, Rgb> = { void: thought.body, rime: thought.brow, rimeCrest: thought.crest };
/**
 * A part cut from the traced family sheet (`studies/thought-born`), `height` world units tall for the whole creature
 * and set with its anchor at (`x`, `y`). The trace's own ink unless `color` is given.
 */
export function traced(creature: string, part: string, height: number, x = 0, y = 0, color?: Rgb, wide = 1): ShapeNode {
  const piece = (parts as Traced)[creature][part],
    [r, g, b] = color ?? inkOf[piece.ink],
    shape = new ShapeNode().fill(r, g, b, 255);
  for (const loop of piece.loops) {
    loop.forEach(([u, v], i) => (i ? shape.lineTo(x + u * height * wide, y + v * height) : shape.moveTo(x + u * height * wide, y + v * height)));
    shape.close();
  }
  return shape;
}

// Rank after sheet 03: one smooth fin leaning back, and one broad crest with a single notch.
const fin: readonly Knot[] = [
  [-0.6, 0.1, 1],
  [-0.5, -0.75],
  [-0.85, -1.5],
  [-0.15, -0.95],
  [0.6, 0.1, 1],
];
const sail: readonly Knot[] = [
  [-1.2, 0.1, 1],
  [-1.6, -1.1],
  [-1.05, -1.95],
  [-0.4, -2.1],
  [-0.15, -1.5, 1],
  [0.25, -1.95],
  [0.75, -1.15],
  [0.9, 0.1, 1],
];
/** Rank as a silhouette: one fin on the crown of a brute, one broad notched crest on a champion. */
export const crest = (x: number, y: number, size: number, champion = false): ShapeNode =>
  lump(thought.crest, placed(champion ? sail : fin, x, y, size, size));
/** A broad broken blade of rime, gripped at (`x`, `y`) and held up and ahead like every carried weapon. */
export function rimeBlade(x: number, y: number, length: number, width: number, color: Rgb = thought.crest): ShapeNode {
  const at = (shaft: number, across: number): Knot => [
    x + shaft * 0.6 + across * 0.8,
    y + shaft * -0.8 + across * 0.6,
    1,
  ];
  const w = width / 2;
  return lump(color, [
    at(-0.14 * length, -0.35 * w),
    at(0.5 * length, -w),
    at(0.84 * length, -0.9 * w),
    at(0.74 * length, -0.1 * w),
    at(length, 0.3 * w),
    at(0.82 * length, w),
    at(-0.14 * length, 0.35 * w),
  ]);
}
/** A limb as one round-ended stroke through its joints. */
export function limb(color: Rgb, width: number, ...joints: readonly (readonly [number, number])[]): ShapeNode {
  const shape = new ShapeNode()
    .strokeWidth(width)
    .strokeFill(color[0], color[1], color[2], 255)
    .strokeCap('round')
    .strokeJoin('round');
  joints.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  if (joints.length === 1) shape.lineTo(joints[0][0] + 0.01, joints[0][1]);
  return shape;
}
export const boughClubAngle = Math.atan2(-0.8, 0.6);

/** A plain heavy club: a bough gripped at (`x`, `y`), thickest at its far end under a cap of rime. */
export function boughClub(x: number, y: number, length: number, girth: number): [ShapeNode, ShapeNode] {
  const at = (shaft: number, across: number, corner = 0): Knot => [x + shaft * 0.6 + across * 0.8, y + shaft * -0.8 + across * 0.6, corner];
  const w = girth / 2,
    wood = lit('wood') as Rgb;
  return [
    lump(wood, [at(-0.14 * length, -0.3 * w, 1), at(0.5 * length, -0.7 * w), at(0.9 * length, -w), at(length, 0), at(0.9 * length, w), at(0.5 * length, 0.7 * w), at(-0.14 * length, 0.3 * w, 1)]),
    lump(thought.brow, [at(0.66 * length, -0.86 * w, 1), at(0.9 * length, -1.08 * w), at(1.04 * length, 0), at(0.9 * length, 1.08 * w), at(0.7 * length, 0.2 * w), at(0.74 * length, -0.4 * w)]),
  ];
}
