import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { makeTile, Terrain, Layer } from '../../packages/engine/src/world-types';
import { Person, Role, Calling, Race, Activity } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { point } from '../../packages/engine/src/geometry';
import { addInventory, bareHandsRate, harvestSeconds, itemCatalog, itemSpec, lineOf, workEfficiency, workItem, type WorkKind } from '../../packages/engine/src/equipment';
import { bear } from '../../packages/engine/src/sprout-gear';
import * as mining from '../../packages/engine/src/mining';

// Wooden gear with an iron make of the same kind; the stone tier and the basket are in tool-variety.test.ts.
// Tools come from the workbench; weapons, the shield and armor from the smithy.
const wooden = itemCatalog.filter((item) => item.material === 'wood' && item.tier === 1 && item.workshop !== null && item.visual !== 'basket');

function fixture(size = 32) {
  const map = new WorldMap();
  map.columns = map.rows = size;
  map.mapSeed = 5;
  map.origin = point(12, 12);
  map.tiles = Array.from({ length: size * size }, () => ({
    ...makeTile(),
    terrain: Terrain.Grass,
    revealed: true,
  }));
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array((size * 2 + 1) ** 2).fill(0.4));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  map.sites = [];
  map.reveal(size / 2, size / 2, size * 2);
  const town = new Town(map, size),
    camp = new Building(0, Structure.Camp, point(12, 12), 0, 0),
    smith = new Building(1, Structure.Weaponsmith, point(18, 12), 0, 0);
  const bench = new Building(2, Structure.Workbench, point(9, 15), 0, 0);
  camp.village = smith.village = bench.village = 0;
  town.placed = [camp, smith, bench];
  town.nextId = 3;
  town.migrateSettlements();
  const p = new Person(0, 'Asa', Role.Resident, Calling.Settler, Race.Human, 5, camp.door());
  p.home = p.village = 0;
  p.autoMode = false;
  p.food = p.rest = p.health = p.hydration = 1;
  p.stress = 0;
  town.folk = [p];
  town.nextPerson = 1;
  town.animals = [];
  town.beasts = [];
  town.editHour(9);
  town.wildlifeDay = town.days;
  town.changes++;
  town.tick(0);
  town.orderStop([0]);
  return { town, p, camp, smith, bench };
}
function hold(town: Town, p: Person, id: string | null): void {
  if (!id) return;
  expect(bear(p, id, 'tool1')).toBe(true);
}
const step = (town: Town) => {
  town.wildlifeDay = town.days;
  town.advance(0.05);
};
/** Seconds of real simulated work for one tree or one load of stone, from the first blow to the load in hand. */
function harvestTime(tool: string | null, stone: boolean): number {
  const { town, p } = fixture(),
    map = town.map();
  let cell = 18 * map.width() + 15;
  if (!stone) map.at(15, 18).trees = 1;
  else {
    cell = -1;
    for (let x = 20; x < 26 && cell < 0; ++x) {
      map.at(x, 22).terrain = Terrain.Rock;
      if (mining.deposit(map, x, 22)) cell = 22 * map.width() + x;
    }
  }
  hold(town, p, tool);
  expect(stone ? town.orderMine([0], cell) : town.orderChop([0], cell)).toBe(true);
  const working = stone ? Activity.Mining : Activity.Felling;
  for (let i = 0; i < 2000 && (p.activity !== working || p.moving()); ++i) step(town);
  const started = town.clock();
  for (let i = 0; i < 2000 && !p.carrying; ++i) step(town);
  expect(p.carrying).toBe(3);
  return town.clock() - started;
}
/** Seconds to raise a tent whose materials are already on site. */
function buildTime(tool: string | null): number {
  const { town, p, camp } = fixture();
  hold(town, p, tool);
  const at = point(camp.center.x - 5, camp.center.y + 4);
  expect(town.place(Structure.Tent, at, 0)).toBe(true);
  const tent = town.buildings().at(-1)!;
  tent.materials.delivered = tent.materials.required.clone();
  expect(town.orderBuild([0], tent.id)).toBe(true);
  for (let i = 0; i < 4000 && (p.activity !== Activity.Building || p.moving()); ++i) step(town);
  const started = town.clock();
  for (let i = 0; i < 8000 && !tent.built(); ++i) step(town);
  expect(tent.built()).toBe(true);
  return town.clock() - started;
}
const rank = (bare: number, wood: number, iron: number) => {
  console.log(
    `${expect.getState().currentTestName}: bare ${bare.toFixed(1)} s, wooden ${wood.toFixed(1)} s, smith ${iron.toFixed(1)} s`,
  );
  expect(wood).toBeLessThan(bare * 0.83); // A field worker also walks between work spots.
  expect(iron).toBeLessThan(wood * 0.9);
};

describe('wooden gear from the workbench', () => {
  it('is cheap, gold-free and weaker than the iron make of the same kind', () => {
    expect(wooden.map((item) => item.id)).toEqual([
      'wooden-axe',
      'wooden-pick',
      'wooden-mallet',
      'wooden-hoe',
      'wooden-shovel',
      'wooden-sword',
      'wooden-club',
      'short-bow',
      'wooden-spear',
      'wooden-staff',
      'shield',
      'wooden-armor',
    ]);
    for (const item of wooden) {
      expect(item.cost.gold, item.id).toBe(0);
      expect(item.cost.wood, item.id).toBeGreaterThan(0);
      expect(item.cost.stone, item.id).toBeLessThanOrEqual(1);
      expect(item.cost.planks + item.cost.cutStone + item.cost.mana, item.id).toBe(0);
      expect(item.minimumLevel, item.id).toBe(1);
      expect(item.stationLevel, item.id).toBe(1);
      expect(item.workshop, item.id).toBe(item.category === 'tool' ? Structure.Workbench : Structure.Weaponsmith);
      const iron = itemCatalog.find((other) => other.tier === 3 && other.workshop !== null && lineOf(other) === lineOf(item))!;
      expect(iron, item.id).toBeDefined();
      expect(item.attackBonus, item.id).toBeLessThanOrEqual(iron.attackBonus);
      if (item.category === 'tool') {
        expect(item.work).toEqual(iron.work);
        expect(item.rate).toBeGreaterThan(bareHandsRate);
        expect(item.rate).toBeLessThan(iron.rate);
      } else if (item.category === 'weapon') {
        expect(item.attackBonus, item.id).toBeLessThan(iron.attackBonus);
        expect(item.reach, item.id).toBeLessThanOrEqual(iron.reach);
      } else if (item.block) expect(item.block).toBeLessThan(iron.block);
      else expect(item.defense).toBeLessThan(iron.defense);
    }
  });
});


describe('work timed with bare hands, a wooden tool and the smith’s tool', () => {
  it('gives every matching job one quarter of its bare-handed throughput per displayed point', () => {
    for (const tool of itemCatalog.filter((item) => item.work.length)) {
      const p = new Person(0, 'Crafter', Role.Resident, Calling.Settler, Race.Human, 0, point());
      p.level = Person.maximumLevel;
      addInventory(p, tool.id);
      for (const job of tool.work)
        expect(workEfficiency(p, job) / bareHandsRate, tool.id).toBeCloseTo(1 + tool.tier / 4, 8);
    }
  });
  it('fells a tree', () => {
    const [bare, wood, iron] = [null, 'wooden-axe', 'axe'].map((tool) => harvestTime(tool, false));
    rank(bare, wood, iron);
    expect(bare).toBeCloseTo(15, 0);
    expect(wood).toBeCloseTo(harvestSeconds(itemSpec('wooden-axe')!.rate), 0);
    expect(iron).toBeCloseTo(15 / 1.75, 0);
  });
  it('breaks a load of stone', () => {
    const [bare, wood, iron] = [null, 'wooden-pick', 'pickaxe'].map((tool) => harvestTime(tool, true));
    rank(bare, wood, iron);
  });
  it('raises a building', () => {
    const [bare, wood, iron] = [null, 'wooden-mallet', 'hammer'].map(buildTime);
    rank(bare, wood, iron);
  });
  it('rates the work by the best tool in hand', () => {
    const { town, p } = fixture();
    const kinds: WorkKind[] = ['woodcutting', 'mining', 'construction', 'crafting', 'farming'];
    for (const kind of kinds) expect(workEfficiency(p, kind)).toBe(bareHandsRate);
    hold(town, p, 'wooden-axe');
    expect(bear(p, 'axe', 'tool2')).toBe(true);
    expect(workItem(p, 'woodcutting')?.id).toBe('axe');
    expect(workEfficiency(p, 'woodcutting') / bareHandsRate).toBeCloseTo(1.75);
    expect(structureSpec(Structure.Camp).name).toBe('Camp');
  });
});
