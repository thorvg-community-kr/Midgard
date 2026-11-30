import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { Terrain, Layer } from '../../packages/engine/src/world-types';
import { Activity, Calling, Person, Race, Role } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { point, type Point } from '../../packages/engine/src/geometry';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { encodeTown, decodeTown } from '../../packages/engine/src/save-game';
import { addInventory, roadShovel } from '../../packages/engine/src/equipment';

/** A flat meadow with a camp at (12, 20) and founders with camp shovels at its door; `wood` plants trees on tiles. */
function meadow(founders: number, wood: (x: number, y: number) => number = () => 0): Town {
  const map = WorldMap.generate(5, 48, 40);
  map.ymir = null;
  map.fire = null;
  map.stream = { path: [], width: [] };
  for (const layer of map.layers) layer.fill(0.4);
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  for (let y = 0; y < 40; ++y)
    for (let x = 0; x < 48; ++x)
      Object.assign(map.at(x, y), { terrain: Terrain.Grass, trees: wood(x, y), wild: 0, revealed: true, dungeon: -1 });
  map.sites = [];
  const town = new Town(map, 48);
  town.wildlifeDay = 0;
  const camp = new Building(0, Structure.Camp, point(12, 20), 0, 0);
  camp.village = 0;
  town.placed.push(camp);
  town.nextId = 1;
  town.foundSettlement(0);
  Object.assign(town.stock(), new Resources(1000, 1000, 1000, 1000, 1000, 1000));
  town.folk = Array.from({ length: founders }, (_, id) => {
    const p = new Person(id, id ? 'Embla' : 'Askr', Role.Resident, Calling.Settler, Race.Human, 0, camp.door());
    p.inventory[0] = { item: 'camp-shovel', quantity: 1 };
    p.home = p.village = 0;
    p.food = p.rest = p.health = p.hydration = 0.9;
    return p;
  });
  town.nextPerson = founders;
  town.editHour(9);
  town.tick(0);
  return town;
}
/** Everyone lays a road east from the camp: the game seconds it took, the tiles each of them walked and how many of
 * those led back along the road (trips to deliver a load left out of both: the stores take all of it). */
function lay(town: Town, tiles: number): { seconds: number; walked: number[]; back: number[] } {
  town.buildRoad([sharpAnchor(point(13.2, 20)), sharpAnchor(point(13.2 + tiles, 20))]);
  const road = town.roads().roads()[0],
    folk = town.people();
  town.orderRoadwork(folk.map((p) => p.id), road.id);
  const walked = folk.map(() => 0),
    back = folk.map(() => 0),
    last = folk.map((p) => ({ ...p.position }));
  for (let step = 0; step < 9000; ++step) {
    town.advance(0.1);
    folk.forEach((p, k) => {
      const delivering = p.activity === Activity.Hauling || (p.activity === Activity.DeliveringMaterials && p.carrying > 0);
      if (!delivering) walked[k] += Math.hypot(p.position.x - last[k].x, p.position.y - last[k].y);
      if (!delivering && p.position.x < last[k].x) back[k] += last[k].x - p.position.x;
      last[k] = { ...p.position };
    });
    if (road.built >= 1) return { seconds: (step + 1) / 10, walked, back };
  }
  return { seconds: Infinity, walked, back };
}

describe('a crew on one road', () => {
  it('assigns only shovel carriers in a mixed group and stops a saved order when the shovel has gone', () => {
    const town = meadow(2), [digger, other] = town.folk;
    other.inventory[0] = { item: 'hammer', quantity: 1 };
    town.orderHold([other.id]);
    expect(town.buildRoad([sharpAnchor(point(13.2, 20)), sharpAnchor(point(23, 20))])).toBe(true);
    const road = town.roads().roads()[0];
    expect(town.orderRoadwork([other.id], road.id)).toBe(false);
    expect(town.orderRoadwork([other.id, digger.id], road.id)).toBe(true);
    expect(other.holding).toBe(true);
    for (let i = 0; i < 40 && road.built === 0; i++) town.advance(0.1);
    expect(road.built).toBeGreaterThan(0);
    digger.inventory[0] = null;
    const saved = decodeTown(encodeTown(town), map => new Town(map, 48, true));
    for (const settlement of [town, saved]) {
      const site = settlement.roads().road(road.id)!, before = site.built, worker = settlement.person(digger.id)!;
      for (let i = 0; i < 40; i++) settlement.advance(0.1);
      expect(site.built).toBe(before);
      expect(worker.task).not.toBe(Activity.Roadwork);
      addInventory(worker, 'wooden-shovel');
      expect(roadShovel(worker)?.id).toBe('wooden-shovel');
      expect(settlement.orderRoadwork([worker.id], road.id)).toBe(true);
      for (let i = 0; i < 80 && site.built === before; i++) settlement.advance(0.1);
      expect(site.built).toBeGreaterThan(before);
      expect(settlement.person(other.id)!.task).not.toBe(Activity.Roadwork);
    }
  });

  it('lays a clear way about twice as fast with two as with one', () => {
    const solo = meadow(1), crew = meadow(2);
    const one = lay(solo, 10), two = lay(crew, 10);
    expect(one.seconds).toBeGreaterThan(75);
    expect(one.seconds).toBeLessThan(85);
    expect(two.seconds).toBeLessThan(45);
    for (const worker of [...solo.folk, ...crew.folk]) expect(worker).toMatchObject({ level: 1, experience: 0 });
  });
  it('lays up to a wood at the far end of the way instead of walking there and back', () => {
    // Six trees on the last two tiles of a way of fourteen: the front has to come to them.
    const far = (x: number, y: number) => (x >= 25 && x <= 26 && y >= 19 && y <= 21 ? 3 : 0),
      crew = lay(meadow(2, far), 14),
      alone = lay(meadow(1, far), 14);
    expect(crew.seconds).toBeLessThan(180);
    for (const tiles of crew.walked) expect(tiles).toBeLessThan(27);
    expect(alone.walked[0]).toBeLessThan(36);
  });
  it('clears a thick wood on the way without walking up and down the road', () => {
    // Trees on eight tiles of a way of ten, three rows deep. Before, each of the two walked ninety tiles.
    const thick = (x: number, y: number) => (x >= 15 && x <= 22 && y >= 19 && y <= 21 ? 2 : 0),
      crew = lay(meadow(2, thick), 10);
    expect(crew.seconds).toBeLessThan(350);
    for (const tiles of crew.walked) expect(tiles).toBeLessThan(55);
  });
  it('fells a tree in the way from the front and lays on, without a step back along the road', () => {
    // Four single trees two tiles apart: alone, a worker used to walk back seven tiles for them.
    const sparse = (x: number, y: number) => (y === 20 && x >= 16 && x <= 22 && x % 2 === 0 ? 1 : 0),
      thick = (x: number, y: number) => (x >= 15 && x <= 22 && y >= 19 && y <= 21 ? 2 : 0);
    expect(lay(meadow(1, sparse), 10).back[0]).toBeLessThan(0.2);
    // In a thick wood only the shuffle from tree to tree is left: it was thirty-eight tiles alone, fifteen in a crew.
    expect(lay(meadow(1, thick), 10).back[0]).toBeLessThan(9);
    for (const tiles of lay(meadow(2, thick), 10).back) expect(tiles).toBeLessThan(4);
  });
});

describe('a crew at the front of a road', () => {
  /** Everyone lays a road from the camp to `to`: the times someone left the laying and was back at it within three
   * seconds. */
  function watch(town: Town, to: Point): { returns: number; laid: boolean } {
    town.buildRoad([sharpAnchor(point(13.2, 20)), sharpAnchor(to)]);
    const road = town.roads().roads()[0],
      folk = town.people();
    town.orderRoadwork(folk.map((p) => p.id), road.id);
    const seen = folk.map(() => ({ activity: Activity.Roadwork, left: -Infinity })),
      out = { returns: 0, laid: false };
    for (let frame = 0; frame < 30000 && !out.laid; ++frame) {
      town.advance(1 / 30);
      folk.forEach((p, k) => {
        const was = seen[k];
        if (p.activity !== was.activity) {
          if (was.activity === Activity.Roadwork) was.left = frame;
          else if (p.activity === Activity.Roadwork && frame - was.left <= 90) ++out.returns;
          was.activity = p.activity;
        }
      });
      out.laid = road.built >= 1;
    }
    return out;
  }
  // The way runs north from the camp, so a step aside to make room for a crew mate is a step east or west.
  const north = point(13.2, 10),
    east = point(23.2, 20);
  it('does not leave the front and come back on a clear way, alone or in a crew', () => {
    expect(watch(meadow(1), north)).toEqual({ returns: 0, laid: true });
    expect(watch(meadow(2), north)).toEqual({ returns: 0, laid: true });
    expect(watch(meadow(3), east)).toEqual({ returns: 0, laid: true });
  });
  it('does not leave the front and come back each time a tree of the way is felled', () => {
    const eastWood = (x: number, y: number) => (x >= 15 && x <= 18 && y >= 19 && y <= 21 ? 2 : 0),
      northWood = (x: number, y: number) => (y >= 13 && y <= 17 && x >= 12 && x <= 14 ? 2 : 0);
    expect(watch(meadow(1, eastWood), east)).toEqual({ returns: 0, laid: true });
    expect(watch(meadow(2, northWood), north)).toEqual({ returns: 0, laid: true });
  });
});
