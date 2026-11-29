import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { DungeonKind, Layer, Terrain, makeTile } from '../../packages/engine/src/world-types';
import { Calling, Monster, Role } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { Structure } from '../../packages/engine/src/building-catalog';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { separateMonsters } from '../../packages/engine/src/monster-navigation';

/** Open grass with a camp to the south-east and a long pond in the raider's way: the way round is by its south end. */
function fixture(seed = 5) {
  const size = 48,
    map = new WorldMap();
  map.columns = map.rows = size;
  map.mapSeed = seed;
  map.origin = { x: 40, y: 26 };
  map.tiles = Array.from({ length: size * size }, () => ({ ...makeTile(), terrain: Terrain.Grass, revealed: true }));
  for (let y = 10; y <= 20; ++y) for (const x of [30, 31]) map.tiles[y * size + x].terrain = Terrain.Water;
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(97 * 97).fill(0.4));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  map.sites = [{ name: 'Raid source', kind: DungeonKind.Cave, origin: { x: 6, y: 6 }, discovered: true }];
  const town = new Town(map, size);
  town.placed.push(new Building(0, Structure.Camp, point(40, 26), 0, 0));
  town.nextId = 1;
  town.migrateSettlements();
  town.folk = [];
  town.editHour(12);
  town.wildlifeDay = town.days;
  town.tick(0);
  return town;
}

describe('a raider pressed against a blocked cell', () => {
  it('marches in a broad front, funnels through a pass, and spreads on the far side', () => {
    const town = fixture();
    for (const tile of town.world.tiles) tile.terrain = Terrain.Grass;
    for (let y = 0; y < town.world.rows; y++)
      if (y !== 18) town.world.at(22, y).terrain = Terrain.Mountain;
    town.open[0] = 1;
    town.days = 21;
    town.raidCount = 8;
    town.editHour(12);
    ++town.changes;
    town.tick(0);
    let searches = 0, longSearches = 0;
    const originalPath = town.grid.path.bind(town.grid);
    town.grid.path = (from, to, ...rest) => {
      ++searches;
      if (distance(from, to) >= 15) ++longSearches;
      return originalPath(from, to, ...rest);
    };
    sendRanks(town, 0, Array(32).fill(MonsterRank.Swarmer));
    const pack = town.monsters().filter(m => m.raider);
    expect(pack.length).toBeGreaterThanOrEqual(30);
    expect(longSearches).toBe(1);
    const musterSearches = searches;
    const crossings = [14, 22.5, 32].map(x => ({ x, byId: new Map<number, number>() }));
    for (let i = 0; i < 500 && crossings[2].byId.size < pack.length; ++i) {
      town.time += 0.1;
      const before = pack.map(m => m.position);
      town.stir(0.1);
      for (let n = 0; n < pack.length; ++n) {
        const { id, position } = pack[n];
        expect(town.grid.walkable(position)).toBe(true);
        for (const { x, byId } of crossings)
          if (!byId.has(id) && before[n].x < x && position.x >= x) byId.set(id, position.y);
      }
    }
    for (const section of crossings) expect(section.byId.size).toBe(pack.length);
    const widths = crossings.map(({ byId }) => Math.max(...byId.values()) - Math.min(...byId.values()));
    expect(widths[0]).toBeGreaterThan(3);
    expect(widths[1]).toBeLessThan(1);
    expect(widths[2]).toBeGreaterThan(3);
    // Walking the established routes, including the pass, does not demand fresh pathfinding every tick.
    expect(searches - musterSearches).toBeLessThan(pack.length * 2);
  });
  it('keeps a walking raider on the same side of its ridge when another brushes past it', () => {
    const town = fixture();
    for (const tile of town.world.tiles) tile.terrain = Terrain.Grass;
    town.world.at(30, 20).terrain = Terrain.Mountain;
    ++town.changes;
    town.tick(0);
    const along = point(31.5, 19.97);
    const walker = new Monster(town.nextMonster++, 0, point(29.95, 19.97), [along]);
    walker.rank = MonsterRank.Swarmer;
    walker.raider = true;
    walker.prey = town.placed[0].id;
    const neighbour = new Monster(town.nextMonster++, 0, point(29.95, 19.59));
    neighbour.rank = MonsterRank.Swarmer;
    town.beasts.push(walker, neighbour);
    expect(town.grid.clear(walker.position, along, Infinity, true)).toBe(true);
    separateMonsters(town, 0.1);
    expect(town.grid.clear(walker.position, along, Infinity, true)).toBe(true);
  });
  it('takes the last step around a building corner before it can strike the wall', () => {
    const town = fixture(), camp = town.placed[0], half = camp.footprint().half;
    const raider = new Monster(town.nextMonster++, 0, point(camp.center.x + half + 0.4, camp.center.y + half + 0.4));
    raider.raider = true;
    raider.prey = camp.id;
    raider.home = { ...raider.position };
    town.beasts.push(raider);
    town.stir(0);
    expect(camp.health).toBe(1);
    expect(raider.path.length).toBeGreaterThan(0);
    for (let i = 0; i < 80 && camp.health === 1; ++i) town.advance(0.05);
    expect(camp.health).toBeLessThan(1);
    const hit = town.hits().find(h => h.person < 0 && h.onPerson)!;
    expect(distance(hit.from, hit.to)).toBeLessThanOrEqual(0.43);
  });
  it('slides round the corner instead of standing there for the rest of the raid', () => {
    const town = fixture(),
      // The last sliver of open ground west of the pond's south end: the first step toward the camp clips its corner.
      start = point(29.9998, 20.9017);
    expect(town.grid.walkable(start)).toBe(true);
    expect(town.grid.walkable(point(30.5, 20.5))).toBe(false);
    const raider = new Monster(town.nextMonster++, 0, { ...start });
    raider.home = { ...start };
    raider.health = raider.vigor = 100;
    raider.raider = true;
    town.beasts.push(raider);
    for (let i = 0; i < 60; ++i) {
      town.wildlifeDay = town.days;
      town.advance(0.1);
    }
    expect(distance(raider.position, start)).toBeGreaterThan(3);
  });
});

describe('surface melee targeting', () => {
  function resident(town: Town, position: Point, calling = Calling.Settler) {
    const person = town.makePerson(Role.Resident, calling, position);
    town.folk.push(person);
    return person;
  }

  function raider(town: Town, position: Point) {
    const beast = new Monster(town.nextMonster++, 0, position);
    beast.home = { ...position };
    beast.raider = true;
    beast.strength = 0.05;
    town.beasts.push(beast);
    return beast;
  }

  function fight(town: Town, seconds: number) {
    const victims: number[] = [];
    for (let tick = 0; tick < Math.round(seconds * 10); ++tick) {
      town.time += 0.1;
      town.stir(0.1);
      for (const hit of town.blows)
        if (hit.at === town.time && hit.onPerson && hit.person >= 0) victims.push(hit.person);
    }
    return victims;
  }


  it('keeps fighting an accessible opponent when a neighbour edges closer, then replaces a lost target', () => {
    const town = fixture();
    raider(town, point(18, 18));
    const first = resident(town, point(18.42, 18));
    const other = resident(town, point(8, 18));
    expect(fight(town, 2)).toContain(first.id);
    other.position = point(17.64, 18);
    const contestedHits = fight(town, 4);
    expect(new Set(contestedHits)).toEqual(new Set([first.id]));
    first.inside = true;
    expect(fight(town, 3)).toContain(other.id);
  });




  it('splits a packed wave between two defenders who both have room to fight', () => {
    const town = fixture();
    const front = resident(town, point(21, 26));
    const behind = resident(town, point(23.5, 26));
    for (let i = 0; i < 10; ++i)
      raider(town, point(18 - Math.floor(i / 5) * 0.72, 26 + ((i % 5) - 2) * 0.72));
    fight(town, 12);
    const hits = fight(town, 5);
    const onFront = hits.filter(id => id === front.id).length;
    const onRear = hits.filter(id => id === behind.id).length;
    expect(onFront).toBeGreaterThan(0);
    expect(onRear).toBeGreaterThan(0);
    expect(Math.min(onFront, onRear)).toBeGreaterThanOrEqual(Math.max(onFront, onRear) / 2);
  });

});

describe('surface pursuit', () => {
  it.each(['building', 'ridge corner'] as const)('keeps a wandering dungeon defender out of a %s after losing sight of its prey', (obstacle) => {
    const town = fixture();
    const start = obstacle === 'building' ? point(25.5, 19.5) : point(29.99, 20.98);
    const goal = obstacle === 'building' ? point(34, 19.5) : point(30.03, 21.01);
    if (obstacle === 'building')
      town.placed.push(new Building(town.nextId++, Structure.Workbench, point(27, 19.5), 0, 0));
    else town.world.at(30, 20).terrain = Terrain.Mountain;
    ++town.changes;
    town.tick(0);
    const outdoors = new Monster(town.nextMonster++, 0, start, [goal]);
    outdoors.home = start;
    outdoors.brood = 42;
    town.beasts.push(outdoors);
    expect(town.grid.walkable(start)).toBe(true);
    expect(town.grid.walkable(goal)).toBe(true);
    expect(town.grid.clear(start, goal, Infinity, true)).toBe(false);
    for (let i = 0; i < 70; ++i) {
      const from = { ...outdoors.position };
      town.time += .1;
      town.stir(.1);
      expect(town.grid.clear(from, outdoors.position, Infinity, true)).toBe(true);
    }
  });
  it('paces failed searches when the settlement and its residents are on an unreachable shore', () => {
    const town = fixture();
    for (let y = 0; y < town.world.height(); ++y) for (const x of [30, 31]) town.world.at(x, y).terrain = Terrain.Water;
    ++town.changes;
    town.tick(0);
    const start = point(29.95, 18.5), resident = town.makePerson(Role.Resident, Calling.Settler, point(33, 18.5));
    town.folk.push(resident);
    const beast = new Monster(town.nextMonster++, 0, start);
    beast.home = start;
    beast.raider = true;
    town.beasts.push(beast);
    let framesWithSearch = 0;
    let searched = false;
    const path = town.grid.path.bind(town.grid);
    town.grid.path = (...args) => { searched = true; return path(...args); };
    for (let i = 0; i < 30; ++i) {
      searched = false;
      town.time += .1;
      town.stir(.1);
      if (searched) ++framesWithSearch;
    }
    expect(framesWithSearch).toBeLessThan(8);
    expect(town.grid.walkable(beast.position)).toBe(true);
    expect(resident.health).toBe(1);
  });

});
