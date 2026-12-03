import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { browOf } from '../../packages/engine/src/brow-shape';
import { offerLaidWorld, readLaidWorld, ShoreLayout, shoreSamples, takeLaidWorld } from '../../packages/engine/src/laid-worlds';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { captureShore, freshShore, rememberShoreResources, restoreShore } from '../../packages/engine/src/saved-shore';
import { packWorld, unpackWorld } from '../../packages/engine/src/save-game';
import { WorldMap } from '../../packages/engine/src/world-map';
import { Terrain } from '../../packages/engine/src/world-types';

describe('regenerating player terrain from a saved shore', () => {
  it('recreates the founded terrain, woods, boulders and explored ground from a seed and sparse changes', () => {
    const map = newOdinTown(5).world;
    const fresh = captureShore(map);
    expect(fresh.absolute).toBe(false);
    expect(fresh.resources).toHaveLength(0);
    const tree = map.tiles.findIndex(tile => tile.trees > 0);
    const rock = map.tiles.findIndex(tile => tile.terrain === Terrain.Rock && !tile.trees);
    const spent = map.tiles.findIndex((tile, cell) => cell !== rock && tile.terrain === Terrain.Rock);
    expect(Math.min(tree, rock, spent)).toBeGreaterThanOrEqual(0);
    --map.tiles[tree].trees;
    ++map.tiles[tree].wild;
    map.setMiningStage(rock, 2);
    map.tiles[spent].quarried = true;
    map.reveal(3.5, 7, 4);
    if (map.sites.length) map.sites[0].discovered = !map.sites[0].discovered;
    const state = captureShore(map);
    expect(state.resources.map(item => item.cell)).toEqual([tree, rock, spent].sort((a, b) => a - b));
    const restored = restoreShore(state);
    expect(captureShore(restored)).toEqual(state);
    const digest = (world: WorldMap) => createHash('sha256').update(packWorld(world)).digest('hex');
    expect(digest(restored)).toEqual(digest(map));
  });

  it('keeps old or custom resource amounts on a small regenerated world without recording its terrain', () => {
    const map = WorldMap.generate(11, 32, 40);
    // The legacy map has no reliable provenance and its ground can differ from the generator.
    map.tiles[7].terrain = Terrain.Mountain;
    map.tiles[7].trees = 4;
    map.tiles[7].wild = 5;
    map.tiles[8].trees = map.tiles[8].wild = 0;
    map.tiles[9].revealed = !map.tiles[9].revealed;
    const state = captureShore(map);
    expect(state.absolute).toBe(true);
    const restored = restoreShore(state);
    expect(restored.tiles[7]).toMatchObject({ trees: 4, wild: 5 });
    expect(restored.tiles[8]).toMatchObject({ trees: 0, wild: 0 });
    expect(restored.tiles[9].revealed).toBe(map.tiles[9].revealed);
    expect(captureShore(restored)).toEqual(state);
  });

  it('rejects invalid dimensions, out-of-range or repeated cells, impossible boulders and overlapping exploration runs', () => {
    const state = captureShore(WorldMap.generate(11, 32, 32));
    const resource = { cell: 0, trees: 0, wild: 0, quarried: false, miningStage: 0 };
    for (const change of [
      { width: 0 }, { height: 257 }, { layout: 255 }, { seed: -1 },
      { resources: [{ ...resource, cell: -1 }] }, { resources: [{ ...resource, cell: 1024 }] },
      { resources: [resource, resource] }, { resources: [{ ...resource, quarried: true, miningStage: 1 }] },
      { revealed: [{ start: 1023, length: 2 }] }, { revealed: [{ start: 0, length: 2 }, { start: 1, length: 1 }] },
    ]) expect(() => restoreShore({ ...state, ...change })).toThrow(/Invalid saved shore/);
  });

  it('resumes independent worlds from the exact worker recipe, including its prepared shore samples', () => {
    const recipe = { seed: 73142, width: 48, height: 40, layout: ShoreLayout.Brow };
    const map = freshShore(recipe);
    rememberShoreResources(map);
    const bytes = packWorld(map), samples = shoreSamples(map)!;
    const tree = map.tiles.findIndex(tile => tile.trees > 0);
    expect(tree).toBeGreaterThanOrEqual(0);
    --map.tiles[tree].trees;
    const state = captureShore(map);
    offerLaidWorld(recipe, () => unpackWorld(bytes), samples);
    expect(readLaidWorld({ ...recipe, seed: 73143 })).toBe(false);
    expect(readLaidWorld({ ...recipe, height: 48 })).toBe(false);
    expect(readLaidWorld({ ...recipe, layout: ShoreLayout.Strand })).toBe(false);
    expect(readLaidWorld(recipe)).toBe(true);
    const generate = vi.spyOn(WorldMap, 'generate');
    try {
      const first = restoreShore(state);
      expect(browOf(first)?.samples?.values[0]).toBe(samples[0]);
      first.tiles[tree].trees += 8;
      const second = restoreShore(state);
      expect(second.tiles[tree].trees).toBe(map.tiles[tree].trees);
      expect(captureShore(second)).toEqual(state);
      expect(generate).not.toHaveBeenCalled();
    } finally { generate.mockRestore(); }
  });

  it('evicts an unused preparation and its unpacked world when more slots are visited', () => {
    const recipes = [411, 412, 413, 414].map(seed => ({ seed, width: 32, height: 32, layout: ShoreLayout.Raw }));
    const offer = (recipe: typeof recipes[number]) => offerLaidWorld(recipe, () => WorldMap.generate(recipe.seed, 32, 32));
    for (const recipe of recipes.slice(0, 3)) offer(recipe);
    expect(readLaidWorld(recipes[0])).toBe(true);
    expect(readLaidWorld(recipes[1])).toBe(true);
    expect(readLaidWorld(recipes[2])).toBe(true);
    offer(recipes[3]);
    expect(takeLaidWorld(recipes[0])).toBeUndefined();
    expect(takeLaidWorld(recipes[1])?.seed()).toBe(412);
  });
});
