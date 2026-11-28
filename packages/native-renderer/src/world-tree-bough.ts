// A great low bough of the World Tree: one pale limb that leaves the trunk, arches and bends down toward the
// beach. The wood is fixed; a hanging leaf and eight sprays of gold open at the same sockets as the land is
// purified. The shapes are Codex's traces, baked by studies/world-tree/bake-bough.py.
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import { type Point } from '../../engine/src/geometry';
import { f32 } from '../../engine/src/numeric';
import { boughSprays, type BoughGrowth } from '../../engine/src/world-tree-bough';
import { SceneNode, ShapeNode, type Matrix } from './paint';
import bough from './assets/world-tree-bough.json';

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
  for (const path of paths) {
    const colour = tone ?? palette[path.ink as MaterialName][path.tone as 'lit' | 'shade'],
      shape = new ShapeNode().fill(colour[0], colour[1], colour[2], 255);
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
    into.add(shape);
  }
}
/** What one bough carries of the tree's growth. */
export interface BoughDress {
  /** The hanging leaf of the first people. */
  pendant: boolean;
  /** How many of its eight sprays are out, in their order of opening. */
  sprays: number;
  /** Which leaf of the tree's count (`boughLeaves`) the spray of that order is, so a new one opens slowly. */
  leafOf(order: number): number;
}
/**
 * Paints one bough with its heel on `base` and returns its leaves for the wind. Leaves beyond `shown` (how many
 * the player has already seen on the tree, or -1 for a first look) open from `seconds` on. With `tone` it is
 * painted as a flat silhouette and returns no leaves.
 */
export function paintBough(
  objects: SceneNode,
  base: Point,
  dress: BoughDress,
  set: Setting,
  shown = -1,
  seconds = 0,
  tone?: readonly number[],
): BoughLeaf[] {
  const cos = Math.cos(set.turn ?? 0),
    sin = Math.sin(set.turn ?? 0),
    leaves: BoughLeaf[] = [],
    leaf = (paths: readonly BakedPath[], pivot: readonly number[], index: number, swing: number) => {
      const node = tone ? objects : new SceneNode();
      bakedShapes(node, paths, base.x, base.y, set, tone);
      if (tone) return;
      objects.add(node);
      leaves.push({
        node,
        pivot: {
          x: f32(base.x + pivot[0] * set.wide * cos - pivot[1] * set.high * sin),
          y: f32(base.y + pivot[0] * set.wide * sin + pivot[1] * set.high * cos),
        },
        phase: index * 1.9 + (set.wide < 0 ? 0.8 : 0),
        swing: set.wide < 0 ? -swing : swing,
        opened: shown >= 0 && index >= shown ? seconds : -1,
      });
    };
  bakedShapes(objects, dress.pendant ? bough.living : bough.bare, base.x, base.y, set, tone);
  for (const spray of bough.sprays) if (spray.opens < dress.sprays) leaf(spray.paths, spray.pivot, dress.leafOf(spray.opens), 1);
  bakedShapes(objects, bough.front, base.x, base.y, set, tone);
  if (dress.pendant) leaf(bough.pendant.paths, bough.pendant.pivot, 0, 2.2);
  return leaves;
}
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
