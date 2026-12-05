// A prepared map is immutable between requests. Its reader always returns a fresh, independently editable world.
import { browOf, browReach, shoreDesign } from './brow-shape';
import { experiment } from './experiments';
import type { WorldMap } from './world-map';

/** `Side` is Map 2 as laid before 2026-12-05 (its saves keep it); `SideSmall` the smaller Map 2 laid since (5 was the
 * removed Map 3's). */
export enum ShoreLayout { Raw, Strand, Brow, Bottom, Side, SideSmall = 6 }
export interface ShoreRecipe {
  seed: number;
  width: number;
  height: number;
  layout: number;
}
export function validShoreRecipe({ seed, width, height, layout }: ShoreRecipe): boolean {
  return Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff &&
    Number.isInteger(width) && width >= 32 && width <= 256 && Number.isInteger(height) && height >= 32 && height <= 256 &&
    Number.isInteger(layout) && (layout >= ShoreLayout.Raw && layout <= ShoreLayout.Side || layout === ShoreLayout.SideSmall);
}
export function foundingShore(seed: number, side = experiment('sideMap')): ShoreRecipe {
  const layout = experiment('arena')
    ? (shoreDesign.mode === 'bottom' ? ShoreLayout.Bottom : side ? ShoreLayout.SideSmall : ShoreLayout.Brow) : ShoreLayout.Strand;
  return { seed: seed >>> 0, width: 176, height: 176, layout };
}
const key = (source: number | ShoreRecipe): string => {
  const { seed, width, height, layout } = typeof source === 'number' ? foundingShore(source) : source;
  return `${seed}/${width}/${height}/${layout}`;
};
const prepared = new Map<string, { unpack: () => WorldMap; shore?: Float64Array }>();
// Keep the founding shore and recently visited slots without retaining a map for every seed ever opened.
const capacity = 3;
const shores = new WeakMap<WorldMap, Float64Array>();
const coming = new Map<string, Promise<void>>();
const read = new Map<string, WorldMap>();
function recent(k: string) {
  const laid = prepared.get(k);
  if (laid) {
    prepared.delete(k);
    prepared.set(k, laid);
  }
  return laid;
}

/** A worker-produced shore under the exact seed, dimensions and layout it used. */
export function offerLaidWorld(recipe: ShoreRecipe, unpack: () => WorldMap, shore?: Float64Array): void {
  const k = key(recipe);
  prepared.delete(k);
  prepared.set(k, { unpack, shore });
  read.delete(k);
  if (prepared.size > capacity) {
    const oldest = prepared.keys().next().value!;
    prepared.delete(oldest);
    read.delete(oldest);
  }
}
/** Every half-tile sample of a laid map's reach, made on the thread that lays its shore. */
export function shoreSamples(map: WorldMap): Float64Array | undefined {
  const brow = browOf(map), grid = brow?.samples;
  if (!brow || !grid) return undefined;
  for (let j = 0; j < grid.height; ++j) for (let i = 0; i < grid.width; ++i) browReach(brow, i / 2, j / 2);
  return grid.values;
}
/** Gives a prepared map its samples again after the shore is laid. */
export function restoreShoreSamples(map: WorldMap): void {
  const shore = shores.get(map), grid = browOf(map)?.samples;
  if (shore && grid && grid.values.length === shore.length) grid.values.set(shore);
  shores.delete(map);
}
export function expectLaidWorld(recipe: ShoreRecipe, done: Promise<void>): void {
  const k = key(recipe);
  coming.set(k, done);
  void done.finally(() => { if (coming.get(k) === done) coming.delete(k); });
}
export function laidWorldComing(source: number | ShoreRecipe): Promise<void> | undefined {
  const k = key(source);
  return recent(k) ? Promise.resolve() : coming.get(k);
}
/** Reads the laid map ahead for the next call to takeLaidWorld. */
export function readLaidWorld(source: number | ShoreRecipe): boolean {
  const k = key(source), laid = recent(k);
  if (!laid) return false;
  if (!read.has(k)) {
    const map = laid.unpack();
    if (laid.shore) shores.set(map, laid.shore);
    read.set(k, map);
  }
  return true;
}
export function takeLaidWorld(source: number | ShoreRecipe): WorldMap | undefined {
  const k = key(source);
  if (!readLaidWorld(source)) return undefined;
  const world = read.get(k);
  read.delete(k);
  return world;
}
