// A player save regenerates the shore. Only resources changed on it and exploration travel with the town.
import { bottomWayOf, browOf } from './brow-shape';
import { restoreShoreSamples, ShoreLayout, takeLaidWorld, validShoreRecipe, type ShoreRecipe } from './laid-worlds';
import { settlePlaces } from './place-order';
import { clearField } from './play-area-settling';
import { RoadNetwork } from './road-network';
import { shapeShore, shapingOf } from './shore-shaping';
import { WorldMap } from './world-map';
import type { Sight, Tile } from './world-types';

export interface SavedShore extends ShoreRecipe {
  /** A legacy or custom map has no starting resource counts to compare against. */
  absolute: boolean;
  resources: { cell: number; trees: number; wild: number; quarried: boolean; miningStage: number }[];
  revealed: { start: number; length: number }[];
  discovered: number[];
  sights: Sight[];
}

interface StartingShore extends ShoreRecipe {
  resources: Uint32Array;
}
const startingResources = new WeakMap<WorldMap, StartingShore>();
const restoredShapes = new WeakSet<WorldMap>();
/** An archive already regenerated this shore using its saved layout. */
export const restoredShoreShape = (map: WorldMap): boolean => restoredShapes.has(map);
const layoutOf = (map: WorldMap) => browOf(map) ? (browOf(map)!.stage ? ShoreLayout.Stage : browOf(map)!.long ? ShoreLayout.Long : browOf(map)!.side ? ShoreLayout.Side : ShoreLayout.Brow) : bottomWayOf(map) ? ShoreLayout.Bottom :
  shapingOf(map) ? ShoreLayout.Strand : ShoreLayout.Raw;
const resourceBits = (tile: Tile): number =>
  tile.trees | (tile.wild << 8) | (Number(tile.quarried) << 16) | ((tile.miningStage ?? 0) << 17);

/** Both the worker-provided and synchronous shores have finished shaping and clearing at this point. */
export function rememberShoreResources(map: WorldMap): void {
  startingResources.set(map, {
    seed: map.seed(), width: map.width(), height: map.height(), layout: layoutOf(map),
    resources: Uint32Array.from(map.tiles, resourceBits),
  });
}

const uint = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
export function validateShoreRecipe(recipe: ShoreRecipe): void {
  if (!validShoreRecipe(recipe)) throw new Error('Invalid saved shore');
}

export function captureShore(map: WorldMap): SavedShore {
  const seed = map.seed(), width = map.width(), height = map.height(), layout = layoutOf(map);
  validateShoreRecipe({ seed, width, height, layout });
  if (map.tiles.length !== width * height) throw new Error('Invalid saved shore tiles');
  const starting = startingResources.get(map);
  const base = starting?.seed === seed && starting.width === width && starting.height === height && starting.layout === layout
    ? starting.resources : undefined;
  const resources: SavedShore['resources'] = [], revealed: SavedShore['revealed'] = [];
  let start = -1;
  for (let cell = 0; cell < map.tiles.length; ++cell) {
    const tile = map.tiles[cell];
    if (resourceBits(tile) !== (base?.[cell] ?? 0))
      resources.push({ cell, trees: tile.trees, wild: tile.wild, quarried: tile.quarried, miningStage: tile.miningStage ?? 0 });
    if (tile.revealed) {
      if (start < 0) start = cell;
    } else if (start >= 0) {
      revealed.push({ start, length: cell - start });
      start = -1;
    }
  }
  if (start >= 0) revealed.push({ start, length: map.tiles.length - start });
  return {
    seed, width, height, layout, absolute: !base, resources, revealed,
    discovered: map.sites.flatMap((site, index) => site.discovered ? [index] : []),
    sights: map.sights().map(sight => ({ center: { ...sight.center }, radius: sight.radius })),
  };
}

/** Make a clean shore for the worker or reader. Prepared worlds are unpacked anew for each consumer. */
export function freshShore(recipe: ShoreRecipe): WorldMap {
  const { seed, width, height, layout } = recipe;
  validateShoreRecipe(recipe);
  const world = takeLaidWorld(recipe) ?? WorldMap.generate(seed, width, height, layout !== ShoreLayout.Raw);
  settlePlaces(world);
  if (layout !== ShoreLayout.Raw) {
    const design = layout === ShoreLayout.Stage ? 'stage' : layout === ShoreLayout.Long ? 'long' : layout === ShoreLayout.Side ? 'side' : layout === ShoreLayout.Brow ? 'brow' : layout === ShoreLayout.Bottom ? 'bottom' : 'strand';
    shapeShore({ world, placed: [], network: new RoadNetwork() }, design);
    restoreShoreSamples(world);
    clearField({ world });
  }
  return world;
}

export function restoreShore(data: SavedShore): WorldMap {
  const { width, height, layout, absolute, resources, revealed, discovered, sights } = data;
  validateShoreRecipe(data);
  const count = width * height;
  if (typeof absolute !== 'boolean' || !Array.isArray(resources) || resources.length > count ||
      !Array.isArray(revealed) || revealed.length > count || !Array.isArray(sights) || sights.length > count ||
      !Array.isArray(discovered) || discovered.length > count || discovered.some(id => !uint(id, count - 1)))
    throw new Error('Invalid saved shore data');
  let next = 0;
  for (const item of resources) {
    if (!uint(item.cell, count - 1) || item.cell < next || !uint(item.trees, 255) || !uint(item.wild, 255) ||
        typeof item.quarried !== 'boolean' || !uint(item.miningStage, 3) || (item.quarried && item.miningStage))
      throw new Error('Invalid saved shore resource');
    next = item.cell + 1;
  }
  next = 0;
  for (const run of revealed) {
    if (!uint(run.start, count - 1) || run.start < next || !uint(run.length, count - run.start) || !run.length)
      throw new Error('Invalid saved shore exploration');
    next = run.start + run.length;
  }
  for (const sight of sights)
    if (!Number.isFinite(sight.center.x) || !Number.isFinite(sight.center.y) || !Number.isFinite(sight.radius) || sight.radius < 0)
      throw new Error('Invalid saved shore sight');

  const world = freshShore(data);
  const known = new Set(discovered);
  world.sites.forEach((site, index) => { site.discovered = known.has(index); });
  if (layout !== ShoreLayout.Raw) restoredShapes.add(world);
  if (!absolute) rememberShoreResources(world);
  for (const tile of world.tiles) {
    if (absolute) {
      tile.trees = tile.wild = 0;
      tile.quarried = false;
    }
    tile.revealed = false;
  }
  for (const item of resources) {
    const tile = world.tiles[item.cell];
    tile.trees = item.trees;
    tile.wild = item.wild;
    tile.quarried = item.quarried;
    if (item.miningStage) world.setMiningStage(item.cell, item.miningStage);
  }
  for (const run of revealed)
    for (let cell = run.start; cell < run.start + run.length; ++cell) world.tiles[cell].revealed = true;
  world.seen = sights.map(sight => ({ center: { ...sight.center }, radius: sight.radius }));
  return world;
}
