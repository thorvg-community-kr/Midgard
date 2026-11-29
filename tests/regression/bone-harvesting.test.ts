import { describe, expect, it } from 'vitest';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { heldAmount, packAmount } from '../../packages/engine/src/carried-resources';
import { distance, point } from '../../packages/engine/src/geometry';
import { harvestProduct } from '../../packages/engine/src/harvest-material';
import { boneBed, deposit, position } from '../../packages/engine/src/mining';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';
import { Town } from '../../packages/engine/src/town';
import { Calling, Role } from '../../packages/engine/src/person';

function reachableRibs(town: Town) {
  const map = town.map(), start = map.camp(), beds: number[] = [];
  for (let y = Math.max(0, Math.floor(start.y) - 30); y < Math.min(map.height(), start.y + 30); y++)
    for (let x = Math.max(0, Math.floor(start.x) - 30); x < Math.min(map.width(), start.x + 30); x++) {
      const at = position(x, y);
      if (deposit(map, x, y) && boneBed(map, x, y) && town.grid.walkable(at) && town.grid.path(start, at).length)
        beds.push(y * map.width() + x);
    }
  const range = (cell: number) => distance(start, position(cell % map.width(), Math.floor(cell / map.width())));
  return beds.sort((a, b) => range(a) - range(b));
}


function advanceUntil(town: Town, condition: () => boolean) {
  for (let i = 0; i < 1200 && !condition(); i++) town.advance(0.1);
  expect(condition()).toBe(true);
}

describe('bones from the land', () => {
  it.each([0, 2, 6, 22])('exposes a reachable rib outside the home basin on a compact island of seed %i', seed => {
    const town = new Town(seed, 32), map = town.map(), cells = reachableRibs(town);
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      const x = cell % 32, y = Math.floor(cell / 32);
      expect(Math.hypot(x - map.start().x, y - map.start().y)).toBeGreaterThan(9.6);
    }
  });
  it.each([5, 11, 42])('opens the first bone beds beyond the founding basin on seed %i', seed => {
    const town = new Town(seed), beds = reachableRibs(town), map = town.map(), width = map.width(), home = map.start();
    for (let y = home.y - 20; y <= home.y + 20; ++y) for (let x = home.x - 20; x <= home.x + 20; ++x)
      if (Math.hypot(x - home.x, y - home.y) <= 20) expect(boneBed(map, x, y)).toBe(false);
    expect(beds.length).toBeGreaterThan(0);
    for (const cell of beds)
      expect(harvestProduct(town.map(), cell % width, Math.floor(cell / width), true)).toBe(Product.Bones);
  });

  it('mines loose ribs into a pack and keeps them there through a save', () => {
    const town = new Town(5), map = town.map(), camp = map.camp();
    expect(town.place(Structure.Camp, camp, 0)).toBe(true);
    town.completeConstruction();
    const [miner, other] = [0, 1].map((dx) => {
      const p = town.makePerson(Role.Resident, Calling.Settler, town.grid.nearestWalkable(point(camp.x + dx, camp.y + 3)));
      town.folk.push(p);
      return p;
    });
    town.orderStop([miner.id, other.id]);
    const beds = reachableRibs(town);
    expect(beds.length).toBeGreaterThanOrEqual(3);
    for (const [i, cell] of beds.slice(0, 3).entries()) {
      const x = cell % map.width(), y = Math.floor(cell / map.width());
      const at = position(x, y);
      if (!map.revealed(at)) {
        town.orderMove([miner.id], at);
        advanceUntil(town, () => map.revealed(at));
      }
      expect(town.orderMine([miner.id], cell)).toBe(true);
      advanceUntil(town, () => packAmount(miner, Product.Bones) === (i + 1) * 3);
      town.orderStop([miner.id]);
      expect(map.at(x, y).quarried).toBe(true);
      expect(deposit(map, x, y)).toBe(false);
      expect(town.orderMine([miner.id], cell)).toBe(false);
    }
    expect(town.stock().bones).toBe(0);
    const saved = decodeTown(encodeTown(town), terrain => new Town(terrain, map.width(), true));
    expect(heldAmount(saved.person(miner.id)!, Product.Bones)).toBe(9);
    expect(reachableRibs(saved)).not.toContain(beds[0]);
  });
});
