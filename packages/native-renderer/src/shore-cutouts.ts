// Closed inks from the founding-shore master, baked at village scale. Every part has its own local square.
import paths from './assets/shore-cutouts.json';
import { SceneNode, ShapeNode, type Rgb } from './paint';

import { appendInk, type Contours } from './cutout-ink';

type Part = keyof typeof paths;

/** A loose piece turns about its stitched, tied or pinned end in the parent drawing. */
export interface CutoutHinge {
  paint: SceneNode;
  x: number;
  y: number;
  weight: number;
}

export function swingCutouts(joints: readonly CutoutHinge[], angle: number): void {
  for (const { paint, x, y, weight } of joints) {
    const turn = angle * weight, sin = Math.fround(Math.sin(turn));
    if (paint.matrix[3] === sin) continue;
    const cos = Math.cos(turn);
    paint.transform([cos, -sin, x - cos * x + sin * y, sin, cos, y - sin * x - cos * y, 0, 0, 1]);
  }
}

export function shorePart<K extends Part>(
  name: K, colors: Record<keyof (typeof paths)[K], Rgb>,
  x: number, y: number, width: number, height: number,
): SceneNode {
  const scene = new SceneNode(), inks: Record<string, Contours> = paths[name];
  for (const material of Object.keys(inks) as (keyof typeof colors & string)[]) {
    const shape = new ShapeNode();
    appendInk(shape, inks[material], x, y, width, height);
    const color: Rgb = colors[material];
    scene.add(shape.fill(...color).fillRule('evenOdd'));
  }
  return scene;
}

/** Place the crown in the existing scenery batch, including its wind, picking and fog geometry. */
export function shoreFir(
  stem: ShapeNode, lit: ShapeNode, shade: ShapeNode, snow: ShapeNode | undefined,
  x: number, y: number, halfWidth: number, height: number, rootHeight: number, lean: number, flip: boolean,
): void {
  const w = (flip ? -2 : 2) * halfWidth, left = x - w / 2;
  appendInk(stem, paths.trunk.wood, x - halfWidth * .22, y - rootHeight * 1.7, halfWidth * .44, rootHeight * 1.7);
  appendInk(lit, paths.fir.needles, left, y - height, w, height - rootHeight, lean);
  appendInk(shade, paths.fir.boughs, left, y - height, w, height - rootHeight, lean);
  if (snow) appendInk(snow, paths.fir.rime, left, y - height, w, height - rootHeight, lean);
}
