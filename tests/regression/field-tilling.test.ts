import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { Layer, Terrain, makeTile } from '../../packages/engine/src/world-types';
import { Person, Role, Calling, Race } from '../../packages/engine/src/person';
import { Building, Field } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { contains, point, unproject } from '../../packages/engine/src/geometry';
import { decodeTown, encodeTown, encodeTownPayload } from '../../packages/engine/src/save-game';
import { sealSave } from '../../packages/engine/src/save-archive';
import { ShapeNode } from '../../packages/native-renderer/src/paint';
import { paintOrnaments } from '../../packages/native-renderer/src/world-ground';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';

function fixture() {
  const size = 64,
    map = new WorldMap();
  map.columns = map.rows = size;
  map.mapSeed = 5;
  map.origin = { x: 12, y: 12 };
  map.tiles = Array.from({ length: size * size }, () => ({ ...makeTile(), terrain: Terrain.Grass, revealed: true }));
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array((size * 2 + 1) ** 2).fill(0.4));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  map.sites = [];
  map.reveal(size / 2, size / 2, size * 2);
  const town = new Town(map, size),
    camp = new Building(0, Structure.Camp, point(12, 12), 0, 0),
    farm = new Building(1, Structure.Farm, point(16, 12), 0, 0);
  town.placed.push(camp, farm);
  town.nextId = 2;
  town.migrateSettlements();
  Object.assign(town.stock(), new Resources(1000, 100, 100, 100, 0, 100));
  const p = new Person(0, 'Farmer', Role.Resident, Calling.Settler, Race.Human, 0, point(15, 13));
  p.home = p.village = 0;
  p.food = p.rest = p.hydration = p.health = 1;
  p.stress = 0;
  p.job = farm.id;
  farm.workers = 1;
  town.folk = [p];
  town.nextPerson = 1;
  town.animals = [];
  town.beasts = [];
  town.editHour(9);
  town.wildlifeDay = town.days;
  town.tick(0);
  return { town, farm, p };
}
const plot = [point(17.5, 13), point(21.5, 13), point(21.5, 16), point(17.5, 16)];

describe('breaking in a field', () => {
  it('paints wildflowers in the plot beneath the advancing soil', () => {
    const { town } = fixture();
    town.map().layer(Layer.Moisture).fill(0.48);
    town.map().layer(Layer.Shade).fill(0.8);
    town.farmland.push(new Field(town.nextId++, plot, 0));
    const state = new WorldRendererState({} as never);
    paintOrnaments(state, town.map(), town.climate());
    const hasFlowerInPlot = state.groundCover.children.some((shape) =>
      shape instanceof ShapeNode && shape.commands.some(([op, x, y]) => op === 'E' && contains(plot, unproject(x, y))),
    );
    expect(hasFlowerInPlot).toBe(true);
    const layers = state.world.children, cover = layers.indexOf(state.groundCover);
    expect(cover).toBeGreaterThanOrEqual(0);
    expect(cover).toBeLessThan(layers.indexOf(state.farmland));
  });
  it('keeps old fields fully tilled and saves a half-tilled one', () => {
    const { town } = fixture();
    const old = new Field(town.nextId++, plot, 0);
    town.farmland.push(old);
    expect(old.tilled).toBe(1);
    expect(decodeTown(encodeTown(town), (map) => new Town(map, 64, true)).fields()[0].tilled).toBe(1);
    old.tilled = 0.5;
    const loaded = decodeTown(encodeTown(town), (map) => new Town(map, 64, true));
    expect(loaded.fields()[0].tilled).toBe(0.5);
    expect(loaded.fields()[0].tilledAcres()).toBe(6);
  });

  it('rejects an old tilled share that exceeds the whole plot', () => {
    const { town } = fixture();
    town.farmland.push(new Field(town.nextId++, plot, 0));
    const marker = Math.fround(0.3817563);
    town.fields()[0].tilled = marker;
    const bytes = encodeTownPayload(town), data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(data.getUint32(0, true)).toBeLessThan(29);
    const offsets = [];
    for (let i = 0; i + 4 <= data.byteLength; ++i)
      if (data.getFloat32(i, true) === marker) offsets.push(i);
    expect(offsets).toHaveLength(1);
    data.setFloat32(offsets[0], 1.5, true);
    expect(() => decodeTown(sealSave(bytes), map => new Town(map, 64, true))).toThrow('Invalid crop progress');
  });




});
