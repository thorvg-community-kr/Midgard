// The World Tree in the sea off the founding shore: a trunk as broad as a hill on roots like a giant's knuckles,
// rising straight out of every picture the game can show. Its crown is never seen; the land's meter is on its
// great low boughs (world-tree-bough.ts) and in the golden leaves that drift down past it. A handful of large
// flat shapes; the foot and the folds are Codex's traces, baked by studies/world-tree/bake-trunk.py.
import { palette } from '../../content/src/midgard-palette';
import { type Point } from '../../engine/src/geometry';
import { f32, hash01 } from '../../engine/src/numeric';
import { boughSprays, type BoughGrowth } from '../../engine/src/world-tree-bough';
import { SceneNode, ShapeNode, type Matrix } from './paint';
import { bakedShapes, paintBough, stirBough, type BoughDress, type BoughLeaf, type Setting } from './world-tree-bough';
import trunk from './assets/world-tree-trunk.json';

/** How far the trunk rises above its foot: past the top of any view of the map. */
export const worldTreeHeight = 6400;
/** Half the breadth of roots and boughs about the foot, and how far the roots come down below it. */
const reach = { side: 1350, below: 260 };
/**
 * Like a roof lifted over a figure who walks under it: while Odin stands behind the trunk, all of the tree above
 * the roots is a flat see-through silhouette, so what stands behind it can be seen and pointed at.
 */
export const veilRules = {
  /** How far beside the trunk, on the screen, Odin still counts as behind it. */
  margin: 170,
  /** The silhouette's opacity of 255. */
  opacity: 64,
  /** Seconds to change. */
  ease: 0.33,
};
/**
 * The two great low boughs, their heels hidden in the trunk. The near one is the meter: the hanging leaf and one
 * spray a place. The far one has its own bend, lower and longer, and comes into leaf in the second half of the
 * game, two sprays a place, so that both are full when the game is won.
 */
const near = { x: 40, y: -10, set: { wide: 1.4, high: 1.4 } as Setting },
  far = { x: -30, y: -250, set: { wide: -1.45, high: 0.95, turn: 0.2 } as Setting };
const half = boughSprays / 2;
function dress(growth: BoughGrowth): { near: BoughDress; far: BoughDress } {
  return {
    near: { pendant: growth.leaf, sprays: Math.min(boughSprays, growth.sprays), leafOf: (order) => 1 + order },
    far: {
      pendant: false,
      sprays: Math.max(0, Math.min(boughSprays, (growth.sprays - half) * 2)),
      leafOf: (order) => 1 + half + Math.floor(order / 2),
    },
  };
}
/** A golden leaf adrift: where it falls, how long one fall and the wait before the next take. */
interface Drift {
  node: ShapeNode;
  x: number;
  from: number;
  fall: number;
  every: number;
  phase: number;
}
export interface WorldTree {
  /** All of it, shown only while it is in the view. */
  body: SceneNode;
  /** The trunk and boughs as painted, and their flat silhouette for when Odin is behind them. */
  upper: SceneNode;
  veil: SceneNode;
  /** What of it can be pointed at: the roots always, the trunk and boughs while they are solid. */
  solid: SceneNode[];
  base: Point;
  leaves: BoughLeaf[];
  drifts: Drift[];
  /** 0 solid, 1 see-through, and when it was last eased. */
  lifted: number;
  stirred: number;
}
const lit = palette.bone.lit,
  shade = palette.bone.shade;
/**
 * How far an edge leans at each join of two segments, as a part of the segment's height: it swells a little to
 * one side and the other, never the same twice running, and stands upright where it meets the foot.
 */
const lean = {
  left: [0, 0.11, -0.09, 0.07, -0.12, 0.09, -0.05, 0.11, -0.1],
  edge: [0, -0.1, 0.09, -0.06, 0.11, -0.09, 0.07, -0.1, 0.06],
  right: [0, 0.09, -0.11, 0.12, -0.07, 0.1, -0.12, 0.05, -0.09],
};
/** Appends one edge of the trunk from the cut up (or from the top down) as smooth cubics through every join. */
function edge(shape: ShapeNode, x: number, bottom: number, spans: number, leans: readonly number[], down = false): void {
  const span = trunk.segment.height,
    at = (i: number) => leans[i % leans.length] * (span / 3);
  for (let k = 0; k < spans; k++) {
    const i = down ? spans - 1 - k : k,
      low = bottom - i * span,
      high = low - span;
    if (down) shape.cubicTo(f32(x - at(i + 1)), f32(high + span / 3), f32(x + at(i)), f32(low - span / 3), x, f32(low));
    else shape.cubicTo(f32(x + at(i)), f32(low - span / 3), f32(x - at(i + 1)), f32(high + span / 3), x, f32(high));
  }
}
/**
 * The straight trunk from the foot's cut to its top: one outline for all its height, so no join of two segments
 * can show, its sides and the boundary of light and shade swelling slowly as a grown trunk does. With `tone` it
 * is the flat silhouette alone.
 */
function column(into: SceneNode, base: Point, tone?: readonly number[]): void {
  const left = f32(base.x - trunk.width / 2),
    right = f32(left + trunk.width),
    bottom = f32(base.y + trunk.cut + 1),
    span = trunk.segment.height,
    spans = Math.ceil(worldTreeHeight / span),
    top = f32(bottom - spans * span),
    middle = f32(left + trunk.width * trunk.boundary),
    whole = new ShapeNode().moveTo(left, bottom);
  edge(whole, left, bottom, spans, lean.left);
  // The pale tone stops just short of the dark side's own edge, so it never shows as a line along it.
  whole.lineTo(f32(right - (tone ? 0 : 2)), top);
  edge(whole, f32(right - (tone ? 0 : 2)), bottom, spans, lean.right, true);
  const colour = tone ?? lit;
  into.add(whole.close().fill(colour[0], colour[1], colour[2], 255));
  if (tone) return;
  const dark = new ShapeNode().moveTo(middle, bottom);
  edge(dark, middle, bottom, spans, lean.edge);
  dark.lineTo(right, top);
  edge(dark, right, bottom, spans, lean.right, true);
  into.add(dark.close().fill(shade[0], shade[1], shade[2], 255));
  for (let i = 0; i < spans; i++) bakedShapes(into, trunk.segment.folds, left, f32(bottom - i * span));
}
/**
 * Paints the tree standing on `base` (the middle of the old anchorage). Leaves beyond `shown` open from
 * `seconds` on, as on a bough.
 */
export function paintWorldTree(objects: SceneNode, base: Point, growth: BoughGrowth, shown = -1, seconds = 0): WorldTree {
  const body = new SceneNode(),
    back = new SceneNode(),
    veil = new SceneNode(),
    upper = new SceneNode(),
    foot = new SceneNode(),
    adrift = new SceneNode(),
    leaves: BoughLeaf[] = [],
    drifts: Drift[] = [],
    wear = dress(growth);
  objects.add(body);
  body.add(back).add(veil).add(upper).add(foot).add(adrift);
  bakedShapes(back, trunk.back, base.x, base.y);
  // The far bough first, then the trunk over both heels; the roots stand before it.
  for (const [at, worn] of [
    [far, wear.far],
    [near, wear.near],
  ] as const) {
    const heel = { x: f32(base.x + at.x), y: f32(base.y + at.y) };
    leaves.push(...paintBough(upper, heel, worn, at.set, shown, seconds));
    paintBough(veil, heel, worn, at.set, -1, 0, lit);
  }
  column(upper, base);
  column(veil, base, lit);
  veil.opacity(0);
  bakedShapes(foot, trunk.foot, base.x, base.y);
  // Golden leaves come down past the trunk now and then, more of them as the boughs fill.
  const gold = palette.gilt.lit,
    count = growth.leaf ? 2 + growth.sprays : 0;
  for (let i = 0; i < count; i++) {
    const node = new ShapeNode()
      .moveTo(-7, 0)
      .cubicTo(-3, -4.5, 3, -4.5, 7, 0)
      .cubicTo(3, 4.5, -3, 4.5, -7, 0)
      .close()
      .fill(gold[0], gold[1], gold[2], 255);
    node.opacity(0);
    adrift.add(node);
    drifts.push({
      node,
      x: (hash01(i, 11, 3) - 0.42) * 1100,
      from: 380 + hash01(i, 5, 7) * 260,
      fall: 26 + hash01(i, 2, 9) * 10,
      every: 38 + hash01(i, 8, 1) * 44,
      phase: hash01(i, 4, 6) * 80,
    });
  }
  return { body, upper, veil, solid: [back, upper, foot], base, leaves, drifts, lifted: 0, stirred: -1 };
}
/** Whether a figure whose foot is drawn at `at` stands behind the trunk: farther off than its foot and within its breadth. */
export const behindWorldTree = (base: Point, at: Point): boolean =>
  at.y < base.y + trunk.cut / 2 && Math.abs(at.x - base.x) < trunk.width / 2 + veilRules.margin;
/**
 * The wind in the leaves, the leaves adrift, and the veil: `behind` says that Odin stands behind the trunk.
 * Nothing is drawn while the tree is out of `view`.
 */
export function stirWorldTree(
  tree: WorldTree,
  wind: number,
  seconds: number,
  still: boolean,
  view: { x: number; y: number; zoom: number },
  width: number,
  height: number,
  behind = false,
): void {
  const halfWide = width / 2 / view.zoom,
    halfHigh = height / 2 / view.zoom,
    seen =
      view.x + halfWide > tree.base.x - reach.side &&
      view.x - halfWide < tree.base.x + reach.side &&
      view.y + halfHigh > tree.base.y - worldTreeHeight &&
      view.y - halfHigh < tree.base.y + reach.below;
  if ((tree.body.alpha !== 0) !== seen) tree.body.opacity(seen ? 255 : 0);
  const step = tree.stirred < 0 || still ? 1 : Math.max(0, seconds - tree.stirred) / veilRules.ease,
    lifted = behind ? Math.min(1, tree.lifted + step) : Math.max(0, tree.lifted - step);
  tree.stirred = seconds;
  if (lifted !== tree.lifted || (tree.upper.alpha === 0) !== (lifted === 1)) {
    tree.lifted = lifted;
    // The whole upper tree changes at once: the painted one goes as its one flat tone comes.
    tree.upper.opacity(Math.round(255 * (1 - lifted)));
    tree.veil.opacity(Math.round(veilRules.opacity * lifted));
  }
  if (!seen) return;
  if (lifted < 1) stirBough(tree.leaves, wind, seconds, still);
  for (const drift of tree.drifts) {
    const t = ((seconds + drift.phase) % drift.every) / drift.fall;
    if (still || t >= 1) {
      if (drift.node.alpha !== 0) drift.node.opacity(0);
      continue;
    }
    // Down at an even pace, swinging from side to side as a leaf does, gone as it meets the water.
    const swing = Math.sin(t * 9 + drift.phase),
      x = tree.base.x + drift.x + 26 * swing + 40 * wind * t,
      y = tree.base.y - drift.from * (1 - t),
      angle = 0.5 * Math.cos(t * 9 + drift.phase),
      c = Math.cos(angle),
      s = Math.sin(angle),
      matrix: Matrix = [c, -s, x, s, c, y, 0, 0, 1];
    drift.node.transform(matrix);
    drift.node.opacity(Math.round(255 * Math.min(1, t * 8, (1 - t) * 8)));
  }
}
