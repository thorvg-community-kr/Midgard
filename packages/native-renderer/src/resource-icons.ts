// One icon a resource, for the inventory, the stores beside a camp and what flies into Odin (the user: "The inventory
// → shown with icons. Particles → with icons and so on"). A silhouette of `particle-shapes.ts` in a 24-unit box, in the
// two flat tones of one palette material: its lit face and its shade.
import { Product } from '../../engine/src/building-catalog';
import type { MaterialName } from '../../content/src/midgard-palette';
import { particleShapes, type ShapeName } from './particles/particle-shapes';

export interface ResourceIcon {
  shape: ShapeName;
  material: MaterialName;
}
const icons: Partial<Record<Product, ResourceIcon>> = {
  [Product.Wood]: { shape: 'iconLog', material: 'wood' },
  [Product.Frostwood]: { shape: 'iconLog', material: 'rime' },
  [Product.Stone]: { shape: 'iconRock', material: 'stone' },
  [Product.IronOre]: { shape: 'iconRock', material: 'iron' },
  [Product.CinderOre]: { shape: 'iconRock', material: 'lava' },
  [Product.Bones]: { shape: 'iconBone', material: 'bone' },
  [Product.Hides]: { shape: 'iconHide', material: 'leather' },
  [Product.Food]: { shape: 'iconLoaf', material: 'thatch' },
  [Product.Water]: { shape: 'iconDrop', material: 'water' },
  [Product.Planks]: { shape: 'iconPlanks', material: 'wood' },
  [Product.BoundFrostwood]: { shape: 'iconPlanks', material: 'rime' },
  [Product.CutStone]: { shape: 'iconBlock', material: 'stone' },
  [Product.IronIngot]: { shape: 'iconIngot', material: 'iron' },
  [Product.Embersteel]: { shape: 'iconIngot', material: 'fire' },
  [Product.Goods]: { shape: 'iconCoin', material: 'gilt' },
  [Product.Mana]: { shape: 'iconCrystal', material: 'crystal' },
};
/** The icon of a resource; a plain rock for anything without one of its own. */
export const resourceIcon = (product: Product): ResourceIcon => icons[product] ?? { shape: 'iconRock', material: 'stone' };
/** The icon's two layers of cubic loops (lit, shade), in its 24-unit box. */
export const iconLayers = (product: Product) => particleShapes[resourceIcon(product).shape].layers;
