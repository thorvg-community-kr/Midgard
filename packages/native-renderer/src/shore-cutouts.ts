// Closed inks from the founding-shore master, baked at village scale. Every part has its own local square.
import paths from './assets/shore-cutouts.json';
import { ShapeNode } from './paint';

import { appendInk } from './cutout-ink';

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
