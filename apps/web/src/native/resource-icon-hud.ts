// A resource's icon on the interface: the very cubics that fly in the world (`resource-icons.ts`), in the two flat
// tones of its palette material.
import type { Context } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import type { Product } from '../../../../packages/engine/src/building-catalog';
import { iconLayers, resourceIcon } from '../../../../packages/native-renderer/src/resource-icons';

/** An owned picture in the resource kit's 24-unit coordinates, centred on the origin. */
export function resourcePicture(c: Context, product: Product, alpha = 255) {
  const scene = new c.tvg.Scene(), material = palette[resourceIcon(product).material];
  iconLayers(product).forEach((loops, layer) => {
    const shape = new c.tvg.Shape();
    for (const loop of loops) {
      shape.moveTo(loop[0], loop[1]);
      for (let i = 2; i + 5 < loop.length; i += 6)
        shape.cubicTo(loop[i], loop[i + 1], loop[i + 2], loop[i + 3], loop[i + 4], loop[i + 5]);
      shape.close();
    }
    shape.fill(...(layer ? material.shade : material.lit), alpha);
    scene.add(shape);
    shape.dispose();
  });
  return scene;
}
/** Draws a resource's icon `px` pixels across, centred on `x`, `y`. */
export function drawResourceIcon(c: Context, product: Product, x: number, y: number, px: number, alpha = 255): void {
  const k = px / 24;
  c.paint(`resource-icon/${product}/${alpha}`, () => resourcePicture(c, product, alpha),
    { e11: k, e12: 0, e13: x, e21: 0, e22: k, e23: y, e31: 0, e32: 0, e33: 1 });
}
