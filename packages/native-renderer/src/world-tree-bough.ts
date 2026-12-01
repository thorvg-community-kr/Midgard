// The World Tree's leaves and baked shapes: how a baked piece of Codex's kit is set down as flat shapes, the small wood
// that carries its leaves, and how the leaves stir in the wind and grow out of their sockets as they open.
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import { point, type Point } from '../../engine/src/geometry';
import { sampleSpine, throughKnots, type Twig } from './branch-shape';
import { f32 } from '../../engine/src/numeric';
import { boughSprays, type BoughGrowth } from '../../engine/src/world-tree-bough';
import { SceneNode, ShapeNode, type Matrix } from './paint';

export interface BakedPath {
  ink: string;
  tone: string;
  loops: number[][];
}
/** How long a leaf takes to open. */
const opening = 2.4;

export interface BoughLeaf {
  node: SceneNode;
  pivot: Point;
  /** Its own place in the wind's rhythm. */
  phase: number;
  /** How far it swings, the hanging leaf most. */
  swing: number;
  /** When it began to open, or -1 for a leaf that was there already. */
  opened: number;
}
/** How a baked piece is set down: a scale (negative `wide` mirrors it) and a turn about its own origin. */
export interface Setting {
  wide: number;
  high: number;
  /** Radians, clockwise on the screen. */
  turn?: number;
}
/** Baked paths as flat shapes about (`x`, `y`); `tone` paints them all in one colour, for a silhouette. */
export function bakedShapes(
  into: SceneNode,
  paths: readonly BakedPath[],
  x: number,
  y: number,
  set: Setting = { wide: 1, high: 1 },
  tone?: readonly number[],
): void {
  const cos = Math.cos(set.turn ?? 0),
    sin = Math.sin(set.turn ?? 0),
    px = (u: number, v: number) => f32(x + (u * set.wide) * cos - (v * set.high) * sin),
    py = (u: number, v: number) => f32(y + (u * set.wide) * sin + (v * set.high) * cos);
  // Neighbouring paths of one colour are one shape: the kit's loops all turn one way, so they fill as one.
  let shape: ShapeNode | null = null,
    last = '';
  for (const path of paths) {
    const colour = tone ?? palette[path.ink as MaterialName][path.tone as 'lit' | 'shade'],
      key = colour.join();
    if (!shape || key !== last) {
      shape = new ShapeNode().fill(colour[0], colour[1], colour[2], 255);
      into.add(shape);
      last = key;
    }
    for (const loop of path.loops) {
      shape.moveTo(px(loop[0], loop[1]), py(loop[0], loop[1]));
      for (let i = 2; i < loop.length; i += 6)
        shape.cubicTo(
          px(loop[i], loop[i + 1]),
          py(loop[i], loop[i + 1]),
          px(loop[i + 2], loop[i + 3]),
          py(loop[i + 2], loop[i + 3]),
          px(loop[i + 4], loop[i + 5]),
          py(loop[i + 4], loop[i + 5]),
        );
      shape.close();
    }
  }
}
/**
 * The wood under each of the kit's leaf parts, in kit pixels about its socket: the stalk along the kit's own and the
 * short stalks from it to each leaf's foot, with their widths at the root (a swelling where it leaves its wood), along
 * the middle and at the tip under the leaf. The user, 2026-11-29: "the 'branch' parts of the branch stick out a little
 * and do not look good", so the kit's traced wood, thin with nubs, is drawn as small limbs of the limbs' own form.
 */
interface StalkPlan {
  knots: [number, number][];
  /** Root, middle, tip. */
  width: [number, number, number];
}
const stalkPlans: Record<'spray-green' | 'spray-gold' | 'first-leaf', { main: StalkPlan; sides: StalkPlan[] }> = {
  'spray-green': {
    main: { knots: [[0, -3], [47, -13], [73, -18], [130, -17], [167, -14], [197, -18], [220, -15], [247, -3], [278, 10]], width: [21, 15, 6] },
    sides: [
      { knots: [[70, -17], [75, -26], [78, -33]], width: [11, 9, 7] },
      { knots: [[126, -15], [132, -3], [137, 8]], width: [11, 9, 7] },
      { knots: [[191, -17], [196, -24], [200, -30]], width: [11, 9, 7] },
    ],
  },
  'spray-gold': {
    main: { knots: [[0, -3], [47, -12], [80, -20], [130, -22], [180, -18], [213, -17], [247, -8], [282, 4]], width: [21, 15, 6] },
    sides: [
      { knots: [[76, -20], [79, -30], [81, -38]], width: [11, 9, 7] },
      { knots: [[130, -20], [136, -7], [142, 3]], width: [11, 9, 7] },
      { knots: [[196, -18], [200, -27], [203, -34]], width: [11, 9, 7] },
    ],
  },
  'first-leaf': { main: { knots: [[0, 0], [47, 1], [73, 16], [92, 31]], width: [18, 13, 5] }, sides: [] },
};
export type LeafPart = keyof typeof stalkPlans;
/** Kit pixels a stalk runs on under its leaf. */
const tuck = 10;
/**
 * How wide a stalk is along it: thinning from a swelling at its root to its tip, its root end rounded off like a knob
 * of grown wood (its socket lies within the wood it leaves).
 */
const stalkWidth =
  ([root, middle, tip]: readonly number[], scale: number) =>
  (u: number) =>
    scale * Math.sqrt(Math.min(1, 0.04 + u / 0.07)) * (tip + (middle - tip) * (1 - u) + (root - middle) * Math.max(0, 1 - u / 0.3) ** 2);
/** The stalks of a leaf part set on `at` (as `bakedShapes` sets it), ready for `paintTwigs`. */
export function stalksOf(part: LeafPart, at: Point, set: Setting, drop: readonly number[] = []): Twig[] {
  const cos = Math.cos(set.turn ?? 0),
    sin = Math.sin(set.turn ?? 0),
    place = ([u, v]: readonly number[]) => point(at.x + u * set.wide * cos - v * set.high * sin, at.y + u * set.wide * sin + v * set.high * cos),
    scale = Math.abs(set.high),
    plan = stalkPlans[part],
    // Each stalk runs on a little into the foot of its leaf, so its thin tip lies under the leaf.
    spine = (knots: [number, number][]) => {
      const [a, b] = knots.slice(-2),
        len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return sampleSpine(throughKnots([...knots, [b[0] + ((b[0] - a[0]) / len) * tuck, b[1] + ((b[1] - a[1]) / len) * tuck]].map(place)), 6);
    },
    main: Twig = { samples: spine(plan.main.knots), width: stalkWidth(plan.main.width, scale) };
  const sides = plan.sides.filter((_, i) => !drop.includes(i)).map((side): Twig => ({ samples: spine(side.knots), width: stalkWidth(side.width, scale) }));
  return [...sides, main];
}
/**
 * A spray of the kit is four leaves: one at the tip of its stalk and one at the end of each of its three side stalks
 * (`stalkPlans`' sides: up near the root, down in the middle, up toward the tip). Which side each baked path belongs to,
 * -1 for the tip's.
 */
const pathSides: Record<'spray-green' | 'spray-gold', number[]> = {
  'spray-gold': [-1, -1, 1, 0, 1, 2, 2, 0],
  'spray-green': [-1, -1, 1, 0, 1, 2, 2, 0, 0],
};
/** A spray's baked paths without the leaves of the dropped side stalks. */
export function sprayPaths<T>(part: 'spray-green' | 'spray-gold', paths: readonly T[], drop: readonly number[]): T[] {
  return paths.filter((_, i) => !drop.includes(pathSides[part][i]));
}
/**
 * How sparse the leaves are. The user, 2026-12-01: "the earlier leaves and branches were better. Only, they were stuck
 * together too tightly, and that is what is creepy ... make the leaves sparse, in the earlier way." So of the sixteen
 * sprays only some are out, unevenly spaced along the limbs with bare wood between them, and each carries three of
 * its four leaves (one side stalk and its leaf left out), so every leaf has air round it. `level` is about the share
 * of the earlier leaves that are drawn: 0.7, 0.5 or 0.35 (the studies set it; the game draws 0.5).
 */
export const sprayDensity = { level: 0.5 };
const keptSlots: Record<string, number[]> = {
  '0.7': [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15],
  '0.5': [1, 2, 3, 6, 9, 11, 12, 13, 14, 15],
  '0.35': [1, 3, 6, 9, 11, 13, 15],
};
/** Whether the spray in `slot` (0 to 15) is out at the present density. */
export const sprayKept = (slot: number): boolean => (keptSlots[String(sprayDensity.level)] ?? keptSlots['0.5']).includes(slot);
/** Which side stalk of a spray is left out, by its place: each in turn, so neighbouring sprays differ. */
export const sprayDrop = (place: number): number[] => [(place * 2 + 1) % 3];
/** How much larger or smaller than the kit a spray is drawn, by its place: its size varies. */
export const spraySize = (place: number): number => 0.84 + 0.32 * (((place * 7 + 3) % 11) / 10);
/** Leaves seen for a growth: the hanging leaf first, then the sprays. */
export const boughLeaves = (growth: BoughGrowth): number => (growth.leaf ? 1 + Math.min(boughSprays, growth.sprays) : 0);

const about = (pivot: Point, angle: number, size: number): Matrix => {
  const c = Math.cos(angle) * size,
    s = Math.sin(angle) * size;
  return [c, -s, pivot.x - (c * pivot.x - s * pivot.y), s, c, pivot.y - (s * pivot.x + c * pivot.y), 0, 0, 1];
};
/** Leaves stir a little in the wind, each at its own slow pace; an opening leaf grows out of its socket. */
export function stirBough(leaves: readonly BoughLeaf[], wind: number, seconds: number, still: boolean): void {
  for (const leaf of leaves) {
    const age = leaf.opened < 0 || still ? 1 : Math.min(1, Math.max(0, (seconds - leaf.opened) / opening)),
      size = 0.25 + 0.75 * (1 - (1 - age) ** 3),
      reach = (0.006 + 0.016 * wind) * leaf.swing,
      angle = still
        ? 0
        : reach * (0.7 * Math.sin(seconds * 0.55 + leaf.phase) + 0.3 * Math.sin(seconds * 1.27 + leaf.phase * 1.7));
    leaf.node.transform(about(leaf.pivot, angle, size));
  }
}
