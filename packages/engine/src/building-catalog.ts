import rows from '../data/building-catalog.json';
import { f32 } from './numeric';
export enum Structure {
  Camp,
  Tent,
  Cottage,
  Townhouse,
  Manor,
  MarketStalls,
  MarketHall,
  Bazaar,
  Farm,
  Lumberyard,
  Quarry,
  Well,
  Storehouse,
  Shrine,
  MageTower,
  Portal,
  Tavern,
  Hostel,
  Inn,
  GrandInn,
  Guild,
  GuildHall,
  Chapel,
  Weaponsmith,
  Armorer,
  Apothecary,
  Palisade,
  Keep,
  Castle,
  Torch,
  Sawmill,
  Stoneworks,
  WoodStore,
  Granary,
  StoneStore,
  Watchtower,
  TrainingYard,
  Runestone,
  Workbench,
  Foundry,
  ChickenCoop,
  // Saves before v29 used 41 for a retired wooden wall.
  Cowshed,
  // Appended in save version 33: a fire anyone may build, apart from the camp.
  Campfire,
  // Appended in save version 34: a tile of palisade, an experiment behind the `walls` switch.
  Wall,
  Count,
}
export const craftMaterialKeys = ['hides', 'ironOre', 'cinderOre', 'frostwood', 'ironIngot', 'boundFrostwood', 'embersteel'] as const;
export const resourceKeys = ['gold', 'wood', 'stone', 'food', 'mana', 'water', 'planks', 'cutStone', 'bones', ...craftMaterialKeys] as const;
export const storedResourceKeys = ['wood', 'stone', 'food', 'water', 'planks', 'cutStone', 'bones', ...craftMaterialKeys] as const;
export type ResourceKey = (typeof resourceKeys)[number];
export const resourceName = (key: ResourceKey): string => key.replace(/[A-Z]/g, (letter) => ' ' + letter.toLowerCase());
export class Resources {
  constructor(
    public gold = 0,
    public wood = 0,
    public stone = 0,
    public food = 0,
    public mana = 0,
    public water = 0,
    public planks = 0,
    public cutStone = 0,
    public bones = 0,
    public hides = 0,
    public ironOre = 0,
    public cinderOre = 0,
    public frostwood = 0,
    public ironIngot = 0,
    public boundFrostwood = 0,
    public embersteel = 0,
  ) {}
  static from(amounts: Partial<Record<ResourceKey, number>>): Resources {
    return Object.assign(new Resources(), amounts);
  }
  covers(cost: Resources): boolean {
    return resourceKeys.every((key) => this[key] >= cost[key]);
  }
  add(other: Resources): this {
    for (const key of resourceKeys) this[key] += other[key];
    return this;
  }
  subtract(other: Resources): this {
    for (const key of resourceKeys) this[key] -= other[key];
    return this;
  }
  empty(): boolean {
    return resourceKeys.every((key) => !this[key]);
  }
  clone(): Resources {
    return new Resources(...resourceKeys.map((key) => this[key]));
  }
}
export enum GrowthNeed {
  None,
  Food,
  Market,
  Workers,
  Merge,
  Population,
  Occupancy,
  Income,
  Registry,
}
export enum Faith {
  Dawn,
  Grove,
  Forge,
  Moon,
  Count,
}
export enum Product {
  None,
  Food,
  Wood,
  Stone,
  Goods,
  Mana,
  Water,
  Planks,
  CutStone,
  Bones,
  Hides,
  IronOre,
  CinderOre,
  Frostwood,
  IronIngot,
  BoundFrostwood,
  Embersteel,
}
export const productKeys: Readonly<Record<Product, ResourceKey | null>> = {
  [Product.None]: null, [Product.Goods]: 'gold', [Product.Wood]: 'wood', [Product.Stone]: 'stone',
  [Product.Food]: 'food', [Product.Mana]: 'mana', [Product.Water]: 'water', [Product.Planks]: 'planks',
  [Product.CutStone]: 'cutStone', [Product.Bones]: 'bones', [Product.Hides]: 'hides',
  [Product.IronOre]: 'ironOre', [Product.CinderOre]: 'cinderOre', [Product.Frostwood]: 'frostwood',
  [Product.IronIngot]: 'ironIngot', [Product.BoundFrostwood]: 'boundFrostwood', [Product.Embersteel]: 'embersteel',
};
export const resourceProducts: readonly Product[] = Object.keys(productKeys).map(Number).filter((p) => p !== Product.None);
export interface StructureSpec {
  name: string;
  description: string;
  size: number;
  cost: Resources;
  residents: number;
  jobs: number;
  requiredPopulation: number;
  buildable: boolean;
  product: Product;
  perWorker: number;
  next: Structure;
  growthDays: number;
  need: GrowthNeed;
  needAmount: number;
  upgradeCost: Resources;
  beds: number;
}
const specs: StructureSpec[] = rows.map((row) => ({
  ...row,
  size: f32(row.size),
  cost: Resources.from(row.cost),
  upgradeCost: Resources.from(row.upgradeCost),
}));
export const structureSpec = (kind: Structure): StructureSpec => specs[kind];
export const isSeat = (kind: Structure): boolean =>
  kind === Structure.Camp ||
  kind === Structure.Palisade ||
  kind === Structure.Keep ||
  kind === Structure.Castle;
export const isHome = (kind: Structure): boolean =>
  kind === Structure.Tent ||
  kind === Structure.Cottage ||
  kind === Structure.Townhouse ||
  kind === Structure.Manor;
export const isWall = (kind: Structure): boolean => kind === Structure.Wall;
export const isStore = (kind: Structure): boolean =>
  kind === Structure.Storehouse || kind === Structure.WoodStore || kind === Structure.StoneStore;
export const isMarket = (kind: Structure): boolean =>
  kind === Structure.MarketStalls || kind === Structure.MarketHall || kind === Structure.Bazaar;
export const isLodging = (kind: Structure): boolean =>
  kind === Structure.Hostel || kind === Structure.Inn || kind === Structure.GrandInn;
export const isOutfitter = (kind: Structure): boolean =>
  kind === Structure.Weaponsmith || kind === Structure.Armorer || kind === Structure.Apothecary;
export function buildWork(kind: Structure): number {
  // A tile of palisade is a few stakes driven in, not a house raised.
  if (kind === Structure.Wall) return 2;
  const cost = structureSpec(kind).cost;
  // Dearer since 2026-12-03 (the user: "building costs should be higher ... so producing and upgrading workers
  // matters"): ten and seven tenths of the cost, where it was eight and three fifths.
  return f32(
    10 +
      f32(
        f32(f32(cost.wood + cost.stone + cost.planks * 2 + cost.cutStone * 2) + f32(cost.gold / 2)) *
          f32(0.7),
      ),
  );
}
export function describe(value: Resources): string {
  const parts: string[] = [];
  for (const key of resourceKeys)
    if (value[key]) parts.push(`${value[key]} ${resourceName(key)}`);
  return parts.join(', ') || 'free';
}
export interface Rgb {
  r: number;
  g: number;
  b: number;
}
export interface Stage {
  kind: Structure;
  variant: number;
  dx: number;
  dy: number;
}
