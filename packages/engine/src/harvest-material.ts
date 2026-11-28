import { Product } from './building-catalog';
import { toolFor, type WorkKind } from './equipment';
import { toolInReach } from './odin-stock';
import { isTreeBorn } from './sprout-rules';
import type { Person } from './person';
import * as mining from './mining';
import type { WorldMap } from './world-map';
import { Terrain } from './world-types';

/** A deposit or stand keeps its identity through fog, seasons, regrowth and loading a save. */
export function harvestProduct(map: WorldMap, x: number, y: number, stone: boolean): Product {
  const terrain = map.at(x, y).terrain;
  if (!stone) return terrain === Terrain.Frost ? Product.Frostwood : Product.Wood;
  if (map.basaltCell === y * map.width() + x) return Product.CinderOre;
  if (mining.boneBed(map, x, y)) return Product.Bones;
  if (terrain === Terrain.Ash) return Product.CinderOre;
  if (terrain === Terrain.Frost) return Product.IronOre;
  return mining.ironBearingRock(map, x, y) ? Product.IronOre : Product.Stone;
}
export const harvestAmount = (product: Product): number => product === Product.CinderOre ? 2 : 3;
const tools = {
  [Product.IronOre]: { work: 'mining', tier: 2, needs: 'Needs a stone pick or better' },
  [Product.CinderOre]: { work: 'mining', tier: 3, needs: 'Needs an iron pick or better' },
  [Product.Frostwood]: { work: 'woodcutting', tier: 2, needs: 'Needs a stone axe or better' },
} as const;
function harvestTool(product: Product) {
  if (product === Product.IronOre || product === Product.CinderOre || product === Product.Frostwood) return tools[product];
  return null;
}
export const harvestNeeds = (product: Product, basalt = false): string =>
  basalt ? 'Needs an embersteel pick' : harvestTool(product)?.needs ?? '';
export function canHarvest(person: Person, product: Product, basalt = false): boolean {
  // A tree child may set out for what a tool of Odin's stock can work: it is handed the tool as it begins.
  const tier = (work: WorkKind) => ((isTreeBorn(person) ? toolInReach(person, work) : toolFor(person, [work]))?.tier ?? 0);
  if (basalt) return tier('mining') >= 4;
  const tool = harvestTool(product);
  return !tool || tier(tool.work) >= tool.tier;
}
export const minedProduct = (kind: Product): boolean =>
  kind === Product.Stone || kind === Product.Bones || kind === Product.IronOre || kind === Product.CinderOre;
/** Match the requested material before routing to a deposit or stand. */
export function supplies(map: WorldMap, x: number, y: number, product: Product): boolean {
  const tile = map.at(x, y);
  if (product === Product.Bones) return !tile.quarried && mining.boneBed(map, x, y);
  // Most cells in a search for building stone are grass. Only rock can supply it.
  if (product === Product.Stone && tile.terrain !== Terrain.Rock) return false;
  const stone = minedProduct(product);
  return (stone ? mining.deposit(map, x, y) : tile.trees > 0) && harvestProduct(map, x, y, stone) === product;
}
export function harvestName(product: Product, basalt = false): string {
  if (basalt) return 'Cooled basalt';
  switch (product) {
    case Product.Bones: return 'Exposed ribs';
    case Product.Frostwood: return 'Frostwood spruce';
    case Product.IronOre: return 'Iron vein';
    case Product.CinderOre: return 'Cinder vein';
    case Product.Wood: return 'Tree';
    default: return 'Stone';
  }
}
