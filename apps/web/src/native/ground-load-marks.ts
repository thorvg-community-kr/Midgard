// Loads put down on the ground (`ground-loads.ts`): a few logs or stones lying flat, under every figure like the hover
// ring. Two flat tones a material, smooth curves; one small node a load.
import { SceneNode, ShapeNode } from '../../../../packages/native-renderer/src/paint';
import { palette, type MaterialName } from '../../../../packages/content/src/midgard-palette';
import { Product } from '../../../../packages/engine/src/building-catalog';
import { project } from '../../../../packages/engine/src/geometry';
import { hash01 } from '../../../../packages/engine/src/numeric';
import type { GroundLoad } from '../../../../packages/engine/src/behaviour-state';
import type { GameAppState } from './game-app-state';

interface Laid {
  root: SceneNode;
  shown: Map<number, { node: SceneNode; pieces: number }>;
}
const retained = new WeakMap<SceneNode, Laid>();
const wooden = (product: Product): boolean => product === Product.Wood || product === Product.Frostwood || product === Product.Planks;
const materialOf = (product: Product): MaterialName => (wooden(product) ? 'wood' : product === Product.Bones ? 'bone' : 'stone');
/** One log lying across the ground: a rounded body and its cut end. */
function log(node: SceneNode, x: number, y: number, lit: readonly number[], shade: readonly number[]): void {
  node.add(
    new ShapeNode()
      .moveTo(x - 6, y - 1.6)
      .cubicTo(x - 2, y - 3, x + 3, y - 2.6, x + 6, y - 1.4)
      .cubicTo(x + 7.4, y - 0.4, x + 7.2, y + 1.6, x + 5.6, y + 2)
      .cubicTo(x + 2, y + 2.8, x - 3, y + 2.6, x - 6, y + 1.8)
      .cubicTo(x - 7.2, y + 1, x - 7.2, y - 1, x - 6, y - 1.6)
      .close()
      .fill(shade[0], shade[1], shade[2], 255),
  );
  node.add(
    new ShapeNode()
      .moveTo(x - 6, y - 1.6)
      .cubicTo(x - 2, y - 3, x + 3, y - 2.6, x + 6, y - 1.4)
      .cubicTo(x + 4, y - 0.2, x - 2, y - 0.4, x - 5.6, y + 0.2)
      .cubicTo(x - 6.6, y - 0.2, x - 6.6, y - 1.2, x - 6, y - 1.6)
      .close()
      .fill(lit[0], lit[1], lit[2], 255),
  );
}
/** One stone: a low rounded lump, its top lit. */
function stone(node: SceneNode, x: number, y: number, lit: readonly number[], shade: readonly number[]): void {
  node.add(
    new ShapeNode()
      .moveTo(x - 4.4, y + 1.4)
      .cubicTo(x - 4.8, y - 1.6, x - 1.6, y - 3.4, x + 0.8, y - 3)
      .cubicTo(x + 3.6, y - 2.6, x + 5, y - 0.6, x + 4.4, y + 1.4)
      .cubicTo(x + 2, y + 2.6, x - 2, y + 2.6, x - 4.4, y + 1.4)
      .close()
      .fill(shade[0], shade[1], shade[2], 255),
  );
  node.add(
    new ShapeNode()
      .moveTo(x - 3.8, y + 0.2)
      .cubicTo(x - 3.8, y - 1.8, x - 1.4, y - 3, x + 0.8, y - 2.6)
      .cubicTo(x + 2.8, y - 2.2, x + 3.8, y - 1, x + 3.4, y + 0.2)
      .cubicTo(x + 1, y - 0.6, x - 1.6, y - 0.6, x - 3.8, y + 0.2)
      .close()
      .fill(lit[0], lit[1], lit[2], 255),
  );
}
/** A load's look: one piece for every three it holds, at most four, in a loose heap. */
function heap(load: GroundLoad, pieces: number): SceneNode {
  const node = new SceneNode(),
    material = palette[materialOf(load.product)],
    lay = wooden(load.product) ? log : stone;
  for (let i = 0; i < pieces; ++i) {
    const x = (hash01(load.id, i, 1, 0x1d0a) - 0.5) * 7,
      y = (hash01(load.id, i, 2, 0x1d0a) - 0.5) * 3 - i * 1.6;
    lay(node, x, y, material.lit, material.shade);
  }
  return node;
}
/** Lays this frame's loads, before the renderer syncs the world. */
export function groundLoadMarks(app: GameAppState): void {
  const renderer = app.renderer,
    layer = 'combatGround' in renderer && renderer.combatGround instanceof SceneNode ? renderer.combatGround : null;
  if (!layer) return;
  const loads = app.town.behaviour.loads;
  let laid = retained.get(layer);
  if (!laid) {
    if (!loads.length) return;
    retained.set(layer, (laid = { root: new SceneNode(), shown: new Map() }));
  }
  if (!layer.children.includes(laid.root)) layer.add(laid.root);
  const here = new Set<number>();
  for (const load of loads) {
    here.add(load.id);
    const pieces = Math.max(1, Math.min(4, Math.ceil(load.amount / 3))),
      shown = laid.shown.get(load.id);
    if (shown?.pieces === pieces) continue;
    if (shown) laid.root.remove(shown.node);
    const node = heap(load, pieces),
      at = project(load.at.x, load.at.y);
    node.translate(at.x, at.y);
    laid.root.add(node);
    laid.shown.set(load.id, { node, pieces });
  }
  for (const [id, shown] of laid.shown)
    if (!here.has(id)) {
      laid.root.remove(shown.node);
      laid.shown.delete(id);
    }
}
