// A resource's icon on the interface: the very cubics that fly in the world (`resource-icons.ts`), in the two flat
// tones of its palette material.
import type { Context } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import type { Product } from '../../../../packages/engine/src/building-catalog';
import { iconLayers, resourceIcon } from '../../../../packages/native-renderer/src/resource-icons';

/** Draws a resource's icon `px` pixels across, centred on `x`, `y`; `alpha` dims an empty one. */
export function drawResourceIcon(c: Context, product: Product, x: number, y: number, px: number, alpha = 255): void {
  c.paint(JSON.stringify(['resource-icon', product, x, y, px, alpha]), () => {
    const scene = new c.tvg.Scene(),
      material = palette[resourceIcon(product).material],
      k = px / 24;
    iconLayers(product).forEach((loops, layer) => {
      const shape = new c.tvg.Shape();
      for (const loop of loops) {
        shape.moveTo(x + loop[0] * k, y + loop[1] * k);
        for (let i = 2; i + 5 < loop.length; i += 6)
          shape.cubicTo(x + loop[i] * k, y + loop[i + 1] * k, x + loop[i + 2] * k, y + loop[i + 3] * k, x + loop[i + 4] * k, y + loop[i + 5] * k);
        shape.close();
      }
      const [r, g, b] = layer ? material.shade : material.lit;
      shape.fill(r, g, b, alpha);
      scene.add(shape);
      shape.dispose();
    });
    return scene;
  });
}
