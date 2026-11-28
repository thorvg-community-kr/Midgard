import { describe, expect, it } from 'vitest';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { heldAmount, packAmount } from '../../packages/engine/src/carried-resources';
import { levelVariant } from '../../packages/engine/src/craft-stations';
import { equippedItem, roadShovel } from '../../packages/engine/src/equipment';
import { distance, point } from '../../packages/engine/src/geometry';
import { harvestProduct } from '../../packages/engine/src/harvest-material';
import { boneBed, deposit, position } from '../../packages/engine/src/mining';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';
import { Town } from '../../packages/engine/src/town';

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

function placeBesideCamp(town: Town, kind: Structure) {
  const camp = town.map().camp();
  for (let radius = 2; radius <= 7; radius++)
    for (let y = -radius; y <= radius; y++)
      for (let x = -radius; x <= radius; x++) {
        if (Math.max(Math.abs(x), Math.abs(y)) !== radius) continue;
        if (!town.place(kind, point(camp.x + x, camp.y + y), 0)) continue;
        town.completeConstruction();
        return town.buildings().at(-1)!;
      }
  throw new Error('No legal plot for ' + Structure[kind]);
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

  it('mines loose ribs into a pack, makes a sword and shield and upgrades the worn blade in place', () => {
    const town = new Town(5), map = town.map(), camp = map.camp();
    town.titleAutoplay = true;
    expect(town.place(Structure.Camp, camp, 0)).toBe(true);
    town.completeConstruction();
    expect(town.people().filter(roadShovel)).toHaveLength(1);
    const [miner, other] = town.people();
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
    const saved = decodeTown(encodeTown(town), terrain => new Town(terrain, map.width(), false, true));
    expect(heldAmount(saved.person(miner.id)!, Product.Bones)).toBe(9);
    expect(reachableRibs(saved)).not.toContain(beds[0]);

    const smith = placeBesideCamp(town, Structure.Weaponsmith);
    Object.assign(town.stock(), { wood: 10, stone: 10 });
    for (const [item, slot, left] of [['bone-sword', 'weapon', 6], ['bone-shield', 'offhand', 2]] as const) {
      expect(town.orderCraft(miner.id, smith.id, item)).toBe(true);
      advanceUntil(town, () => equippedItem(miner, slot)?.id === item);
      expect(heldAmount(miner, Product.Bones)).toBe(left);
    }
    expect(town.stock().wood).toBe(8);
    const swordSlot = miner.equipment.weapon;
    expect(town.craftReason(other.id, smith.id, 'bone-spear')).toBe('Complete Training yard');
    smith.variant = levelVariant(2);
    miner.level = 3;
    expect(town.orderCraft(miner.id, smith.id, 'flint-sword')).toBe(true);
    advanceUntil(town, () => equippedItem(miner, 'weapon')?.id === 'flint-sword');
    expect(miner.equipment.weapon).toBe(swordSlot);
    placeBesideCamp(town, Structure.TrainingYard);
    expect(town.orderCraft(miner.id, smith.id, 'bone-spear')).toBe(true);
    advanceUntil(town, () => miner.inventory.some(stack => stack?.item === 'bone-spear'));
    expect(heldAmount(miner, Product.Bones)).toBe(0);
    const loaded = decodeTown(encodeTown(town), terrain => new Town(terrain, map.width(), false, true));
    expect(equippedItem(loaded.person(miner.id)!, 'offhand')?.id).toBe('bone-shield');
  });
});
