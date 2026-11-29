import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Camera, point, project } from '../../packages/engine/src/geometry';
import { Preview } from '../../packages/engine/src/game-tools';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';
import { buildingUnlock } from '../../packages/engine/src/settlement-progression';
import { Town } from '../../packages/engine/src/town';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { Traffic } from '../../packages/engine/src/traffic';
import { WorldRenderer } from '../../packages/native-renderer/src/world-renderer';

/** The version a save was written at: the first little-endian word of its payload. */
const version = (saved: string): number => Buffer.from(saved.split('\n')[1], 'hex').readUInt32LE(0);

function campTown(): Town {
  const town = new Town(5);
  expect(town.place(Structure.Camp, town.map().camp(), 0)).toBe(true);
  town.completeConstruction();
  return town;
}
/** Stakes a campfire on the first free tile a few steps from the camp. */
function stake(town: Town): number {
  const camp = town.map().camp();
  for (let radius = 2; radius <= 6; radius++)
    for (let y = -radius; y <= radius; y++)
      for (let x = -radius; x <= radius; x++)
        if (Math.max(Math.abs(x), Math.abs(y)) === radius && town.place(Structure.Campfire, point(camp.x + x, camp.y + y), 0))
          return town.buildings().at(-1)!.id;
  throw new Error('No plot for a campfire');
}

describe('the campfire, a building of its own', () => {
  it('opens with the camp, is staked and is built by the tree children', () => {
    // Tree children with no raids on them: a town of their own without Odin.
    const town = new Town(5),
      at = town.map().camp();
    for (const dx of [0, 1]) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable({ x: at.x + dx, y: at.y + 3 }));
    expect(buildingUnlock(town, Structure.Campfire).available).toBe(false);
    town.place(Structure.Camp, town.map().camp(), 0);
    town.completeConstruction();
    expect(buildingUnlock(town, Structure.Campfire).available).toBe(true);
    const first = stake(town),
      second = stake(town);
    expect(first).not.toBe(second);
    for (let i = 0; i < 3000 && !town.building(second)!.built(); i++) town.advance(0.1);
    expect([town.building(first)!.built(), town.building(second)!.built()]).toEqual([true, true]);
  });

  it('writes a game without a campfire at its old version, and one with a campfire round trip', () => {
    const town = campTown(),
      without = encodeTown(town);
    expect(version(without)).toBeLessThan(33);
    const id = stake(town);
    town.completeConstruction();
    const saved = encodeTown(town);
    expect(version(saved)).toBe(33);
    const loaded = decodeTown(saved, (map) => new Town(map, 32, true));
    expect(loaded.building(id)?.kind).toBe(Structure.Campfire);
    expect(loaded.building(id)?.built()).toBe(true);
  });
});

describe('where the fire burns', () => {
  let tvg: ThorVGNamespace;
  beforeAll(async () => {
    vi.stubGlobal('OffscreenCanvas', class { getContext() { return { putImageData() {}, clearRect() {} }; } });
    vi.stubGlobal('ImageData', class {});
    const bytes = readFileSync('node_modules/@thorvg/webcanvas/dist/thorvg.wasm');
    tvg = await ThorVG.init({ renderer: 'sw', locateFile: () => `data:application/wasm;base64,${bytes.toString('base64')}` });
  });
  afterAll(() => {
    tvg.term();
    vi.unstubAllGlobals();
  });
  it('draws no fire at the camp and one at each campfire', () => {
    const town = campTown(),
      renderer = new WorldRenderer(tvg),
      at = project(town.map().camp().x, town.map().camp().y),
      draw = () => renderer.update(town, new Traffic(5), new Camera(at.x, at.y, 1), 640, 480, 1, new Preview(), []);
    draw();
    expect(renderer.hearths).toHaveLength(0);
    stake(town);
    stake(town);
    town.completeConstruction();
    draw();
    // Sized to the small people round it.
    expect(renderer.hearths.map((fire) => fire.scale)).toEqual([0.6, 0.6]);
    renderer.dispose();
  });
  it('builds nothing of a campfire outside the region a fixed view builds', () => {
    const town = campTown(),
      renderer = new WorldRenderer(tvg),
      camp = town.map().camp(),
      at = project(camp.x, camp.y),
      draw = () => renderer.update(town, new Traffic(5), new Camera(at.x, at.y, 1), 640, 480, 1, new Preview(), []);
    stake(town);
    town.completeConstruction();
    // A region far from the camp: the fire is not built, and nor is the camp's tree cover round it.
    renderer.buildOnly({ x0: 10, y0: 10, x1: 20, y1: 20 });
    draw();
    expect(renderer.hearths).toHaveLength(0);
    const far = renderer.rowTrees.reduce((n, row) => n + row.children.length, 0);
    // The whole map again: the fire burns and every row's trees are built.
    renderer.buildOnly(null);
    draw();
    expect(renderer.hearths).toHaveLength(1);
    expect(renderer.rowTrees.reduce((n, row) => n + row.children.length, 0)).toBeGreaterThan(far * 10);
    renderer.dispose();
  });
});
