import { describe, expect, it } from 'vitest';
import { attackDungeon } from '../../apps/web/src/native/dungeon-attack';
import { targetedDungeon } from '../../packages/engine/src/dungeon-siege';
import { point } from '../../packages/engine/src/geometry';
import { Calling, Role } from '../../packages/engine/src/person';
import { sealFloors } from '../../packages/engine/src/gate-seals';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { DungeonKind, Layer, Terrain, makeTile } from '../../packages/engine/src/world-types';
import { Sound } from '../../packages/native-audio/src/sound-types';

/** A dungeon across open land, with an island from which no one can march to it. */
function fixture(...callings: Calling[]) {
  const size = 32, map = new WorldMap();
  map.columns = map.rows = size;
  map.origin = point(4, 5);
  map.mapSeed = 7;
  map.tiles = Array.from({ length: size * size }, (_, i) => {
    const x = i % size;
    return { ...makeTile(), terrain: x >= 16 && x < 23 ? Terrain.Sea : Terrain.Grass, revealed: true };
  });
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array((size * 2 + 1) ** 2));
  map.layer(Layer.Land).fill(1);
  map.sites = [
    { kind: DungeonKind.Cave, origin: point(10, 6), name: 'Cave', discovered: true },
    { kind: DungeonKind.Crypt, origin: point(10, 12), name: 'Crypt', discovered: true },
    { kind: DungeonKind.GiantHall, origin: point(8, 15), name: 'Giant hall', discovered: true },
  ];
  const town = new Town(map, size);
  const folk = callings.map((calling, index) => {
    const person = town.makePerson(Role.Resident, calling, point(3 + index, 5));
    town.folk.push(person);
    return person;
  });
  const app = {
    town, cues: [] as Sound[], status: '', paused: false,
  };
  const marching = (gate: number) => folk.filter(p => targetedDungeon(p) === gate).map(p => p.id);
  return { app, town, folk, marching };
}

describe('the dungeon attack command', () => {

  it('uses available settlers when the trained fighter cannot reach the dungeon', () => {
    const { app, folk, marching } = fixture(Calling.Ranger, Calling.Settler, Calling.Settler);
    folk[0].position = point(27, 10);
    expect(attackDungeon(app, 0)).toBe(true);
    expect(marching(0)).toEqual([folk[1].id, folk[2].id]);
  });


  it('accepts dormant dungeons and refuses sealed, undiscovered, breached and neutral sites', () => {
    const { app, town, folk } = fixture(Calling.Settler);
    expect(attackDungeon(app, 0)).toBe(true);
    town.orderHold([folk[0].id]);
    town.depth[0] = sealFloors;
    expect(attackDungeon(app, 0)).toBe(false);
    town.map().sites[1].discovered = false;
    expect(attackDungeon(app, 1)).toBe(false);
    town.map().sites[1].discovered = true;
    town.sieges[1] = { health: 0, summonAt: 1, reviveAt: -1, guardian: -1, village: 0 };
    expect(attackDungeon(app, 1)).toBe(false);
    expect(attackDungeon(app, 2)).toBe(false);
    expect(targetedDungeon(folk[0])).toBe(-1);
  });
});
