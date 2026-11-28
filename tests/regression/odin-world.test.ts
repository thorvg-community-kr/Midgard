import { describe, expect, it } from 'vitest';
import {
  createFirstPeople,
  newOdinTown,
  odinOf,
  steerOdin,
  walkOdin,
} from '../../packages/engine/src/odin-player';
import { bandAttack } from '../../packages/engine/src/odin-band';
import { firstPeopleDeed } from '../../packages/engine/src/odin-identity';
import { distance, point } from '../../packages/engine/src/geometry';
import { Terrain, isWater, unsafeGround, Layer, DungeonKind } from '../../packages/engine/src/world-types';
import { WorldMap } from '../../packages/engine/src/world-map';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { gateSealed, Saga, sagaState, sealable } from '../../packages/engine/src/gate-seals';
import { purifyDungeon, landRenewal } from '../../packages/engine/src/purified-land';
import { Activity, Calling, Race, Role } from '../../packages/engine/src/person';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { heldAmount } from '../../packages/engine/src/carried-resources';
import { harvestProduct } from '../../packages/engine/src/harvest-material';
import { deposit } from '../../packages/engine/src/mining';
import { roadShovel, workItem } from '../../packages/engine/src/equipment';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { Building } from '../../packages/engine/src/town-models';
import { monsterEntrance } from '../../packages/engine/src/town-monsters';
import { dungeonStatus, targetedDungeon } from '../../packages/engine/src/dungeon-siege';
import type { Town } from '../../packages/engine/src/town';

function workUntil(town: Town, complete: () => boolean, seconds = 120): void {
  for (let i = 0; i < seconds * 4 && !complete(); i++) town.advance(0.25);
  expect(complete()).toBe(true);
}

function nearbyMaterial(town: Town, product: Product.Wood | Product.Stone): number {
  const world = town.world,
    odin = odinOf(town)!,
    stone = product === Product.Stone,
    sites = [];
  for (let y = 0; y < world.height(); y++)
    for (let x = 0; x < world.width(); x++) {
      const at = point(x + 0.5, y + 0.5),
        gap = distance(odin.position, at);
      if (
        gap > 30 ||
        !(stone ? deposit(world, x, y) : world.at(x, y).trees) ||
        harvestProduct(world, x, y, stone) !== product
      )
        continue;
      sites.push({ cell: y * world.width() + x, at, gap });
    }
  for (const { cell, at } of sites.sort((a, b) => a.gap - b.gap)) {
    town.reveal(at.x, at.y, 2);
    if (town.orderHarvest([odin.id], cell, product)) return cell;
  }
  throw Error('No reachable material on the founding shore');
}

describe('Odin in the settlement world', () => {
  it('keeps the normal map and lets Odin walk and call the two founders anywhere exactly once', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      map = WorldMap.generate(5);
    expect(town.world.width()).toBe(176);
    expect(town.world.height()).toBe(176);
    expect(town.world.camp()).toEqual(map.camp());
    expect(town.world.sites[0].origin).toEqual(map.sites[0].origin);
    expect(town.world.layer(Layer.Land)).toEqual(map.layer(Layer.Land));
    expect(town.folk.map((p) => p.name)).toEqual(['Odin']);
    expect(town.guests()).toBe(0);
    expect(town.population()).toBe(0);
    expect(sagaState(town)).toBe(Saga.Playing);
    const start = { ...odin.position };
    steerOdin(town, point(1, 0));
    town.advance(2);
    steerOdin(town, point());
    expect(distance(odin.position, start)).toBeGreaterThan(2);
    const saved = loadSavedTown(encodeTown(town));
    expect(createFirstPeople(saved)).toBe(true);
    expect(createFirstPeople(saved)).toBe(false);
    const [god, ...people] = saved.folk;
    expect(people.map((p) => p.name)).toEqual(['Askr', 'Embla']);
    expect(
      people.every((p) => p.role === Role.Resident && p.race === Race.Human && p.calling === Calling.Settler),
    ).toBe(true);
    expect(people.every((p) => distance(p.position, god.position) < 1.5)).toBe(true);
    expect(saved.population()).toBe(2);
    expect(saved.guests()).toBe(0);
    expect(saved.told).toContain(firstPeopleDeed);
    const resumed = loadSavedTown(encodeTown(saved));
    expect(createFirstPeople(resumed)).toBe(false);
    resumed.folk = resumed.folk.filter((p) => p.id === god.id);
    expect(sagaState(resumed)).toBe(Saga.Defeat);
  });
  it('keeps the playable god out of the guest beds and stands when only the founders get new orders', () => {
    const town = newOdinTown(5),
      p = odinOf(town)!;
    createFirstPeople(town);
    const camp = new Building(town.nextId++, Structure.Camp, { ...town.world.camp() }, 0, 0);
    town.placed.push(camp);
    town.foundSettlement(camp.id);
    town.assignHomes();
    expect(p.bed).toBe(-1);
    expect(p.home).toBe(-1);
    const humans = town.folk.slice(1);
    expect(
      town.orderAttackPerson(
        humans.map((person) => person.id),
        p.id,
      ),
    ).toBe(false);
    const held = { ...p.position };
    town.orderMove(
      humans.map((p) => p.id),
      point(102.5, 56.5),
    );
    expect(humans.every((p) => p.task === Activity.Moving)).toBe(true);
    expect(p.task).toBe(Activity.Idle);
    town.advance(2);
    expect(p.position).toEqual(held);
    expect(walkOdin(town, point(-1, -1))).toBe(false);
  });
  it('restores a visiting Odin from an older save as a worker and resumes an unfinished harvest', () => {
    const old = newOdinTown(5),
      original = odinOf(old)!;
    original.role = Role.Guest;
    original.calling = Calling.Traveller;
    original.past = '';
    original.look = 42;
    original.autoMode = true;
    const town = loadSavedTown(encodeTown(old)),
      p = odinOf(town)!;
    expect([p.role, p.calling, p.autoMode]).toEqual([Role.Resident, Calling.Settler, false]);
    const cell = nearbyMaterial(town, Product.Wood),
      before = town.world.tiles[cell].trees;
    workUntil(town, () => p.activity === Activity.Felling && !p.moving());
    const saved = loadSavedTown(encodeTown(town)),
      worker = odinOf(saved)!;
    workUntil(saved, () => heldAmount(worker, Product.Wood) > 0);
    expect(saved.world.tiles[cell].trees).toBe(before - 1);
    expect(saved.population()).toBe(0);
    expect(createFirstPeople(saved)).toBe(true);
    expect(saved.population()).toBe(2);
  });
  it('releases the tree on manual movement and mines stone using the same pack as a settler', () => {
    const town = newOdinTown(5),
      p = odinOf(town)!;
    const cell = nearbyMaterial(town, Product.Wood),
      map = town.world,
      trees = map.tiles[cell].trees;
    workUntil(town, () => p.activity === Activity.Felling && !p.moving());
    steerOdin(town, point(1, 0));
    town.advance(0.25);
    steerOdin(town, point());
    town.advance(0.9);
    expect(p.tree).toBe(-1);
    expect(map.tiles[cell].trees).toBe(trees);
    expect(heldAmount(p, Product.Wood)).toBe(0);
    const rock = nearbyMaterial(town, Product.Stone);
    workUntil(town, () => heldAmount(p, Product.Stone) > 0);
    expect(map.tiles[rock].quarried).toBe(true);
  });
  it('builds a first camp alone and lays a road only with a shovel', () => {
    const town = newOdinTown(5),
      p = odinOf(town)!,
      home = town.world.camp();
    expect(town.place(Structure.Camp, home, 0)).toBe(true);
    const camp = town.camp()!;
    expect(town.orderBuild([p.id], camp.id)).toBe(true);
    workUntil(town, () => camp.built(), 360);
    expect(roadShovel(p)).toBeTruthy();
    const from = camp.door(),
      to = point(from.x + 4, from.y);
    const road = town.network.road(town.network.add([sharpAnchor(from), sharpAnchor(to)]))!;
    const shovel = roadShovel(p)!;
    const slot = p.inventory.findIndex((stack) => stack?.item === shovel.id);
    const stack = p.inventory[slot];
    p.inventory[slot] = null;
    expect(town.orderRoadwork([p.id], road.id)).toBe(false);
    p.inventory[slot] = stack;
    expect(town.orderRoadwork([p.id], road.id)).toBe(true);
    workUntil(town, () => road.built >= 1);
  });
  it('crafts his own axe and works a lumberyard alongside the founders', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      at = town.world.camp();
    const camp = new Building(town.nextId++, Structure.Camp, at, 0, 0);
    const bench = new Building(town.nextId++, Structure.Workbench, point(at.x + 3, at.y + 2), 0, 0);
    const yard = new Building(town.nextId++, Structure.Lumberyard, point(at.x - 3, at.y + 2), 0, 0);
    camp.village = bench.village = yard.village = camp.id;
    town.placed.push(camp, bench, yard);
    town.foundSettlement(camp.id);
    town.stock(camp.id).wood = 20;
    odin.position = town.grid.nearestWalkable(camp.door());
    town.editHour(8);
    expect(town.population()).toBe(0);
    expect(town.idle()).toBe(1);
    expect(town.orderSettlementCraft(bench.id, 'wooden-axe')).toBe(true);
    workUntil(town, () => workItem(odin, 'woodcutting')?.id === 'wooden-axe');
    expect(createFirstPeople(town)).toBe(true);
    const founder = town.folk[1];
    expect(town.assignJob([odin.id, founder.id], yard.id)).toBe(true);
    expect(founder.job).toBe(yard.id);
    expect(yard.workers).toBe(2);
    expect(town.population()).toBe(2);
    workUntil(town, () => odin.activity === Activity.Felling && !odin.moving());
    expect(odin.job).toBe(yard.id);
    expect(yard.workers).toBeGreaterThan(0);
    steerOdin(town, point(1, 0));
    expect(odin.job).toBe(-1);
  });
  it('lets Odin strike a dungeon with the ordinary siege rules and break off on a movement order', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      site = town.world.sites[0];
    site.discovered = true;
    odin.position = town.grid.nearestWalkable(monsterEntrance(site));
    expect(bandAttack(town, 'dungeon', 0)).toBe(true);
    expect(targetedDungeon(odin)).toBe(0);
    const before = dungeonStatus(town, 0).health;
    town.advance(0.25);
    expect(dungeonStatus(town, 0).health).toBeLessThan(before);
    steerOdin(town, point(1, 0));
    expect(targetedDungeon(odin)).toBe(-1);
  });
  it('puts reachable hostile strongholds in distinct districts and keeps coastal halls neutral', () => {
    const t = newOdinTown(71),
      map = t.world,
      base = map.camp();
    const gates = map.sites.filter(sealable);
    expect(gates.length).toBe(8);
    const sectors = new Set(
      gates.map((g) =>
        Math.floor((Math.atan2(g.origin.y - base.y, g.origin.x - base.x) + Math.PI) / (Math.PI / 3)),
      ),
    );
    expect(sectors.size).toBeGreaterThanOrEqual(3);
    expect(gates.every((g) => t.grid.path(base, monsterEntrance(g), true).length >= 2)).toBe(true);
    for (const [i, g] of map.sites.entries())
      if (g.kind === DungeonKind.GiantHall) {
        g.discovered = true;
        expect(bandAttack(t, 'dungeon', i)).toBe(false);
        purifyDungeon(map, i);
      }
    expect(map.purifiedLand).toEqual([]);
  });
  it('restores only local soil when a gate is sealed and reconstructs its region on load', () => {
    const t = newOdinTown(5),
      map = t.world;
    const gate = map.sites.findIndex(
      (s) =>
        sealable(s) &&
        map.tiles.some(
          (tile, i) =>
            (tile.terrain === Terrain.Ash || tile.terrain === Terrain.Frost) &&
            distance(
              point((i % map.width()) + 0.5, Math.floor(i / map.width()) + 0.5),
              point(s.origin.x + 1, s.origin.y + 1),
            ) < 6,
        ),
    );
    expect(gate).toBeGreaterThanOrEqual(0);
    const site = map.sites[gate],
      centre = point(site.origin.x + 1, site.origin.y + 1);
    const cells = map.tiles.map((tile) => ({ ...tile })),
      original = map.layer(Layer.Land).slice();
    t.depth = Array(gate + 1).fill(0);
    t.depth[gate] = 3;
    purifyDungeon(map, gate);
    purifyDungeon(map, gate);
    expect(map.purifiedLand).toHaveLength(1);
    expect(landRenewal(map.purifiedLand, centre.x, centre.y)).toBe(1);
    expect(map.layer(Layer.Land)).toEqual(original);
    let changed = 0;
    map.tiles.forEach((tile, i) => {
      const before = cells[i];
      if (tile.terrain === before.terrain) return;
      ++changed;
      const pos = point((i % map.width()) + 0.5, Math.floor(i / map.width()) + 0.5);
      expect(landRenewal(map.purifiedLand, pos.x, pos.y)).toBeGreaterThan(0.22);
      expect(isWater(before.terrain) || unsafeGround(before.terrain)).toBe(false);
      expect(tile.terrain).toBe(Terrain.Meadow);
      expect(tile.trees).toBe(before.trees);
    });
    expect(changed).toBeGreaterThan(0);
    const other = map.sites.find((s, i) => i !== gate && sealable(s))!;
    expect(landRenewal(map.purifiedLand, other.origin.x + 1, other.origin.y + 1)).toBe(0);
    const loaded = loadSavedTown(encodeTown(t));
    expect(gateSealed(loaded, gate)).toBe(true);
    expect(loaded.world.purifiedLand).toEqual(map.purifiedLand);
    expect(loaded.world.tiles.map((t) => t.terrain)).toEqual(map.tiles.map((t) => t.terrain));
  });
});
