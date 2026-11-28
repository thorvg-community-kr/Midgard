// The shapes of a fight cut from Codex's traced effect sheets (`studies/fx/bake-fight-shapes.py`): Gungnir, the
// call's front, the roots, and the small chips a blow knocks loose. Flat fills in the palette's materials.
import { lit, shade, type MaterialName } from '../../content/src/midgard-palette';
import { ShapeNode, type Rgb } from './paint';
import shapes from './assets/fight-shapes.json';

export type FightShape = keyof typeof shapes;
type Cut = { ink: string; loops: number[][] };

/** A material's tone by the name a baked shape carries: `name` is lit, `name.shade` the shade. */
export function inkOf(name: string): Rgb {
  const [material, tone] = name.split('.');
  return (tone === 'shade' ? shade : lit)(material as MaterialName) as Rgb;
}
/** One traced shape, `scale` screen pixels to a sheet pixel, in its own ink unless `color` is given. */
export function fightShape(name: FightShape, scale: number, color?: Rgb, wide = 1): ShapeNode {
  const cut = (shapes as Record<string, Cut>)[name],
    [r, g, b] = color ?? inkOf(cut.ink),
    node = new ShapeNode().fill(r, g, b, 255),
    kx = scale * wide;
  for (const loop of cut.loops) {
    node.moveTo(loop[0] * kx, loop[1] * scale);
    for (let i = 2; i < loop.length; i += 6)
      node.cubicTo(loop[i] * kx, loop[i + 1] * scale, loop[i + 2] * kx, loop[i + 3] * scale, loop[i + 4] * kx, loop[i + 5] * scale);
    node.close();
  }
  return node;
}
