import { structureIcon } from '../../packages/native-renderer/src/building-icon';
import { ShapeNode } from '../../packages/native-renderer/src/paint';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { Structure } from '../../packages/engine/src/building-catalog';
import { campfireRules } from '../../packages/engine/src/campfire';
import { Camera, distance, point, project } from '../../packages/engine/src/geometry';
import { Preview } from '../../packages/engine/src/game-tools';
import { ensureOdin, newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { raidableBuilding } from '../../packages/engine/src/gate-progression';
import { canClear } from '../../packages/engine/src/town-clearing';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { setShare } from '../../packages/engine/src/odin-band';
import { Monster } from '../../packages/engine/src/person';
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
  // The user, 2026-12-02: "At the start, have a campfire next to Odin by default. Remove the campfire construction
  // feature." (`first-fire.ts`)
  it('stands finished by Odin in a new game, is never built, razed or cleared, and is given to a save without one', () => {
    const town = newOdinTown(5), odin = odinOf(town)!,
      fires = town.placed.filter((b) => b.kind === Structure.Campfire);
    expect(fires.length).toBe(1);
    expect(fires[0].built()).toBe(true);
    expect(distance(fires[0].center, odin.position)).toBeLessThan(7);
    expect(buildingUnlock(town, Structure.Campfire).available).toBe(false);
    expect(raidableBuilding(town, fires[0])).toBe(false);
    expect(canClear(town, 'building', fires[0].id).ok).toBe(false);
    town.placed.length = 0;
    const loaded = loadSavedTown(encodeTown(town));
    expect(loaded.placed.filter((b) => b.kind === Structure.Campfire && b.built()).length).toBe(1);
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

  it('lets wounded Odin and tree children sit by a finished fire and recover to full health', () => {
    const town = campTown(), odin = ensureOdin(town)!, id = stake(town), fire = town.building(id)!;
    const at = town.grid.nearestWalkable(point(fire.center.x + 1.5, fire.center.y));
    const child = makeSprout(town, TreeSpecies.GreenFir, at);
    setShare(town, 0);
    child.autoMode = false;
    odin.position = { ...at };
    odin.health = child.health = 0.5;
    town.tick(0.5);
    expect(odin.campfireRest).toBe(-1);
    expect(child.campfireRest).toBe(-1);
    expect(child.health).toBe(0.5);

    town.completeConstruction();
    const before = odin.health;
    town.tick(0.5);
    expect(odin.health - before).toBeCloseTo(campfireRules.healthPerSecond * 0.5, 6);
    expect(child.health).toBeCloseTo(0.5 + campfireRules.healthPerSecond * 0.5, 6);
    expect([odin.campfireRest, child.campfireRest]).toEqual([id, id]);

    const loaded = decodeTown(encodeTown(town), (map) => new Town(map, 32, true));
    expect(loaded.person(child.id)?.campfireRest).toBe(-1);
    expect(loaded.person(child.id)?.health).toBeCloseTo(child.health, 6);
    for (const p of [odin, child]) p.health = 0.98;
    town.tick(0.5);
    expect([odin.health, child.health]).toEqual([1, 1]);
    town.tick(0.5);
    expect([odin.campfireRest, child.campfireRest]).toEqual([-1, -1]);
  });

  it('interrupts recovery for a move order or a nearby hostile', () => {
    const town = campTown(), odin = ensureOdin(town)!, id = stake(town), fire = town.building(id)!;
    town.completeConstruction();
    const at = town.grid.nearestWalkable(point(fire.center.x + 1.5, fire.center.y));
    const child = makeSprout(town, TreeSpecies.GreenFir, at);
    setShare(town, 0);
    child.autoMode = false;
    odin.position = { ...at };
    odin.health = child.health = 0.5;
    town.tick(0.25);
    expect([odin.campfireRest, child.campfireRest]).toEqual([id, id]);
    steerOdin(town, point(1, 0));
    town.tick(0.1);
    expect([odin.campfireRest, child.campfireRest]).toEqual([-1, id]);
    steerOdin(town, point());
    const foe = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(point(at.x + 2, at.y)));
    foe.raider = true;
    town.beasts.push(foe);
    const before = child.health;
    town.tick(0.25);
    expect([odin.campfireRest, child.campfireRest]).toEqual([-1, -1]);
    expect(child.health).toBeLessThanOrEqual(before);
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
  it('draws the six hearth stones and the two flame colours on the Campfire choice', () => {
    const icon = structureIcon(Structure.Campfire, 82, 82);
    expect(icon.children.map(shape => (shape as ShapeNode).color)).toEqual([
      ...Array(6).fill([70, 66, 70, 255]), [226, 104, 40, 255], [255, 200, 96, 255],
    ]);
  });
  it('draws no fire at an old camp and one at each campfire', () => {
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
