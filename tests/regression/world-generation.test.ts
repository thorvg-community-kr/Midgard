import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { boneRelief, iceShelf, fireSeam, landShift } from '../../packages/engine/src/first-land';
import { WorldMap } from '../../packages/engine/src/world-map';
import { World, DungeonKind, Terrain, isWater } from '../../packages/engine/src/world-types';
import { WalkGrid } from '../../packages/engine/src/walk-paths';
import { RoadNetwork } from '../../packages/engine/src/road-network';
import { distance, normalized, point, sub } from '../../packages/engine/src/geometry';
import { deposit, ironBearingRock, position as boulderFoot } from '../../packages/engine/src/mining';
import { hash01 } from '../../packages/engine/src/numeric';
import { MapDocument } from '../../packages/native-editors/src/map-document';

const digest = (map: WorldMap) => createHash('sha256').update(JSON.stringify(map)).digest('hex');
// Complete maps catch divergence between scheduled generation and immediate new games.
const worlds = [
  [5, 64, 'd50bba59adca81b5ba833d7c370b0b288f4bfa5b993a3955abf89a0e5709a901'],
  [11, 96, '5e2b267aa4a1ef646e1af3451ac01da0ad45ab61a61dc1836dcaab6171c67885'],
  [5, 176, '46b4f7a22b48c1a58c64cda1e5d80f130ee99e32ff4321651999e54fd4f2972b'],
  [4294967295, 64, 'e060e98d07835c5fa44e46b579ec3313834a33350f23fd9b2b4bf9971586fbe7'],
  // On this small map the founders can already see the slopes of Fire Mountain.
  [0, 32, '861680629363ac7882e7bb2fd0c25995d2422b042c43cbaf8d1cc98bc1be3836'],
] as const;
describe('cooperative world generation', () => {
  it.each(worlds)('preserves every field of seed %s on a %s tile map', (seed, size, expected) => {
    expect(digest(WorldMap.generate(seed, size, size))).toBe(expected);
  });
  it('yields to other work, then gives each caller an independent map', async () => {
    let turns = 0;
    const heartbeat = setInterval(() => ++turns, 0);
    try {
      await WorldMap.prepare(5, 64, 64);
      const map = WorldMap.generate(5, 64, 64);
      expect(turns).toBeGreaterThan(0);
      expect(digest(map)).toBe(worlds[0][2]);
      map.at(0, 0).trees = 123;
      expect(digest(WorldMap.generate(5, 64, 64))).toBe(worlds[0][2]);
    } finally {
      clearInterval(heartbeat);
    }
  });
  it('finishes an in-flight seed on an immediate start and stops scheduling its background rows', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout');
    try {
      let cancelled = false;
      const first = WorldMap.prepare(11, 96, 96, false, () => cancelled);
      const second = WorldMap.prepare(11, 96, 96);
      cancelled = true;
      const map = WorldMap.generate(11, 96, 96);
      const scheduled = timers.mock.calls.length;
      await Promise.all([first, second]);
      expect(scheduled).toBeGreaterThan(0);
      expect(timers).toHaveBeenCalledTimes(scheduled);
      expect(digest(map)).toBe(worlds[1][2]);
      map.at(0, 0).trees++;
      expect(digest(WorldMap.generate(11, 96, 96))).toBe(worlds[1][2]);
    } finally {
      timers.mockRestore();
    }
  });
  it('can generate a fresh map after a shared background iterator fails', async () => {
    const failure = new Error('Interrupted terrain sampling');
    const sample = vi.spyOn(WorldMap.prototype, 'terrainAt').mockImplementationOnce(() => { throw failure; });
    try {
      const requests = await Promise.allSettled([WorldMap.prepare(5, 64, 64), WorldMap.prepare(5, 64, 64)]);
      for (const request of requests) expect(request).toEqual({ status: 'rejected', reason: failure });
      expect(digest(WorldMap.generate(5, 64, 64))).toBe(worlds[0][2]);
    } finally {
      sample.mockRestore();
    }
  });
});

describe('the land taking shape', () => {
  it.each([[5, 176, 176], [71, 96, 128]])('raises bone ridges and polar shelves and opens southern lava seams on seed %i', (seed, width, height) => {
    const map = WorldMap.generate(seed, width, height), shift = landShift(seed);
    const features = [
      { strength: boneRelief, terrain: Terrain.Mountain, land: 0, formed: 0 },
      { strength: iceShelf, terrain: Terrain.Ice, land: 0, formed: 0 },
      { strength: fireSeam, terrain: Terrain.Lava, land: 0, formed: 0 },
    ];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const terrain = map.at(x, y).terrain;
      if (terrain === Terrain.Sea) continue;
      const u = (x + .5) / width, v = (y + .5) / height;
      for (const feature of features) {
        if (feature.strength(u - v, u + v - 1, shift) <= .7) continue;
        ++feature.land;
        if (feature.terrain === terrain) ++feature.formed;
      }
    }
    for (const feature of features) {
      expect(feature.land, Terrain[feature.terrain]).toBeGreaterThan(0);
      expect(feature.formed, Terrain[feature.terrain]).toBeGreaterThan(feature.land / 2);
    }
  });
});

describe('the sheltered founding shore', () => {
  it('keeps the spring in place when its water is edited and gives a newly drawn pool iron water', () => {
    const doc = new MapDocument(WorldMap.generate(5, 64, 64)), map = doc.map();
    const cell = map.tiles.findIndex((_, i) => map.springWaterAt(point(i % 64 + .5, Math.floor(i / 64) + .5)));
    expect(cell).toBeGreaterThanOrEqual(0);
    const spring = point(cell % 64 + .5, Math.floor(cell / 64) + .5), inland = map.camp();
    doc.paint(spring, 1, Terrain.Water);
    doc.paint(inland, 1, Terrain.Water);
    expect(map.terrainAt(spring)).toBe(Terrain.Water);
    expect(map.springWaterAt(spring)).toBe(true);
    expect(map.terrainAt(inland)).toBe(Terrain.Water);
    expect(map.springWaterAt(inland)).toBe(false);
  });
  it.each([[5, 176, 176, 16], [71, 96, 128, 16], [0, 32, 32, 16], [0, 256, 32, 16],
    [1364305481, 32, 176, 16], [589751647, 176, 32, 16], [4166667767, 256, 32, 18], [2378209707, 32, 96, 18]])(
    'has one small, inland blue lake near the camp on seed %i at %ix%i', (seed, w, h, farBank) => {
    const map = WorldMap.generate(seed, w, h), wet = new Set<number>(), bank = new Set<number>();
    for (let y = 0; y < h; ++y) for (let x = 0; x < w; ++x) {
      const p = point(x + .5, y + .5);
      if (!map.springWaterAt(p)) continue;
      wet.add(y * w + x);
      expect(map.at(x, y).terrain).toBe(Terrain.Water);
      expect(map.giant()?.covers(p) || map.volcano()?.covers(p)).toBe(false);
      expect(distance(p, map.camp())).toBeGreaterThan(4);
      expect(distance(p, map.camp())).toBeLessThan(farBank);
      for (let j = -1; j <= 1; ++j) for (let i = -1; i <= 1; ++i) {
        if (map.springWaterAt(point(p.x + i, p.y + j))) continue;
        expect(isWater(map.at(x + i, y + j).terrain)).toBe(false);
        bank.add((y + j) * w + x + i);
      }
    }
    expect(wet.size).toBeGreaterThanOrEqual(5);
    expect(wet.size).toBeLessThan(22);
    const queue = [[...wet][0]];
    wet.delete(queue[0]);
    for (let i = 0; i < queue.length; ++i)
      for (const offset of [-1, 1, -w, w]) if (wet.delete(queue[i] + offset)) queue.push(queue[i] + offset);
    expect(wet.size).toBe(0);
    const grid = new WalkGrid();
    grid.rebuild(map, new RoadNetwork());
    expect([...bank].some(cell => grid.path(map.camp(), point(cell % w + .5, Math.floor(cell / w) + .5)).length)).toBe(true);
  });
  it.each([[5, 96], [11, 176]])('spaces ordinary boulders and preserves walkable starter stone on seed %i at size %i', (seed, size) => {
    const map = WorldMap.generate(seed, size, size), grid = new WalkGrid();
    grid.rebuild(map, new RoadNetwork());
    const boulders = new Set<number>();
    let candidates = 0, reachable = 0;
    for (let y = 0; y < size; ++y) {
      for (let x = 0; x < size; ++x) {
        if (map.at(x, y).terrain !== Terrain.Rock || hash01(seed, x, y, 60) >= 0.55) continue;
        if (ironBearingRock(map, x, y)) {
          expect(deposit(map, x, y)).toBe(true);
          continue;
        }
        ++candidates;
        if (!deposit(map, x, y)) continue;
        const cell = y * size + x, foot = boulderFoot(x, y);
        expect(x > 0 && boulders.has(cell - 1)).toBe(false);
        expect(boulders.has(cell - size)).toBe(false);
        boulders.add(cell);
        if (distance(map.camp(), foot) <= 20 && grid.path(map.camp(), foot).length) ++reachable;
      }
    }
    expect(reachable).toBeGreaterThanOrEqual(2);
    expect(boulders.size).toBeLessThan(candidates * .6);
    for (const cell of boulders) map.tiles[cell].quarried = true;
    expect(map.tiles.some((t, cell) => t.terrain === Terrain.Rock && !ironBearingRock(map, cell % size, Math.floor(cell / size)) &&
      deposit(map, cell % size, Math.floor(cell / size)))).toBe(false);
  });
  it('turns the saddles inland where the coast hooks around the camp on seed 18', () => {
    const map = WorldMap.generate(18), grid = new WalkGrid();
    grid.rebuild(map, new RoadNetwork());
    for (const [entry, exit] of [
      [point(105.9, 64.7), point(111.3, 71.9)],
      [point(100.2, 66.5), point(99.8, 75.5)],
    ]) {
      expect(grid.path(map.camp(), entry).length).toBeGreaterThan(0);
      expect(grid.clear(entry, exit, Infinity)).toBe(true);
      expect(grid.walkable(exit)).toBe(true);
    }
  });
  // Seed 6 has high ground across a pass. On seed 8, a lake runs up against the back of the rim.
  it.each([1, 5, 6, 8, 11])('leaves passes through the ridges and one hostile cave beyond them on seed %i', (seed) => {
    const map = WorldMap.generate(seed), camp = map.camp(), grid = new WalkGrid();
    grid.rebuild(map, new RoadNetwork());
    const hostile = map.dungeons().filter(site => site.kind !== DungeonKind.GiantHall);
    const halls = map.dungeons().filter(site => site.kind === DungeonKind.GiantHall);
    const range = (site: (typeof hostile)[number]) => distance(camp, point(site.origin.x + 1, site.origin.y + 1));
    // The four places of the thought (the user, 2026-11-30).
    expect(hostile).toHaveLength(4);
    expect(hostile.filter(site => range(site) <= 28)).toEqual([hostile[0]]);
    expect(hostile[0].kind).toBe(DungeonKind.Cave);
    expect(map.destination(hostile[0])).toBe(World.Jotunheim);
    expect(range(hostile[0])).toBeGreaterThanOrEqual(20);
    expect(hostile.slice(1).every(site => range(site) >= 38)).toBe(true);
    expect(halls).toHaveLength(2);
    expect(range(halls[1])).toBeGreaterThan(range(halls[0]));
    for (const site of map.dungeons()) {
      const door = point(site.origin.x + 1, site.origin.y + 2.3);
      expect(grid.path(camp, door).length, site.name).toBeGreaterThan(0);
    }

    // Both shoulders of the inhabited basin curve back to the shore.
    const inland = normalized(sub(camp, map.giant()!.center()));
    const beside = (side: number, forward: number) =>
      point(camp.x + inland.x * forward - inland.y * side, camp.y + inland.y * forward + inland.x * side);
    const peaks = (left: number, right: number, near: number, far: number): number => {
      let count = 0;
      for (let f = near; f <= far; ++f) for (let s = left; s <= right; ++s)
        if (map.cell(beside(s, f))?.terrain === Terrain.Mountain) ++count;
      return count;
    };
    expect(peaks(-5, 5, 0, 7)).toBe(0);
    expect(peaks(-3, 3, 12, 18)).toBeGreaterThan(10);
    for (const side of [-1, 1]) {
      expect(peaks(side < 0 ? -18 : 6, side < 0 ? -6 : 18, 1, 8)).toBeGreaterThan(12);
      // A pass accommodates several rays side by side from the basin through the rim.
      let run = 0, widest = 0;
      for (let i = 3; i < 30; ++i) {
        const angle = side * i * .04;
        const inner = beside(9 * Math.sin(angle), 9 * Math.cos(angle));
        const outer = beside(18 * Math.sin(angle), 18 * Math.cos(angle));
        const clear = grid.walkable(inner) && grid.walkable(outer) &&
          grid.clear(inner, outer, Infinity) && grid.path(camp, inner).length > 0;
        run = clear ? run + 1 : 0;
        widest = Math.max(run, widest);
      }
      expect(widest).toBeGreaterThanOrEqual(4);
    }
  });
});
