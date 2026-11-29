import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { DungeonKind, Layer, Terrain, makeTile } from '../../packages/engine/src/world-types';
import { Activity, Calling, Monster, Person, Race, Role } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { itemCatalog } from '../../packages/engine/src/equipment';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';

function fixture() {
  const map = new WorldMap();
  map.columns = map.rows = 48;
  map.mapSeed = 5;
  map.origin = { x: 12, y: 12 };
  map.tiles = Array.from({ length: 48 * 48 }, () => ({ ...makeTile(), terrain: Terrain.Grass, revealed: true }));
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(97 * 97).fill(0.4));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  map.sites = [{ name: 'Raid source', kind: DungeonKind.Cave, origin: { x: 38, y: 38 }, discovered: true }];
  map.reveal(24, 24, 100);
  const town = new Town(map, 48);
  town.placed.push(new Building(0, Structure.Camp, point(12, 12), 0, 0));
  town.nextId = 1;
  town.migrateSettlements();
  Object.assign(town.stock(), new Resources(200, 60, 60, 60, 0, 60, 20, 20));
  town.folk = [];
  town.nextPerson = 0;
  town.editHour(12);
  town.wildlifeDay = town.days;
  town.tick(0);
  return town;
}
function resident(town: Town, at: Point, calling: Calling, visual: string | null = null, level = 5) {
  const p = new Person(town.nextPerson++, `R${town.nextPerson}`, Role.Resident, calling, Race.Human, 0, { ...at });
  p.home = p.village = 0;
  p.food = p.rest = p.health = p.hydration = 1;
  p.level = level;
  p.stress = 0;
  p.activity = p.task = Activity.Idle;
  p.until = town.clock();
  town.folk.push(p);
  if (visual) {
    const item = itemCatalog
      .filter((i) => i.category === 'weapon' && i.visual === visual && i.minimumLevel <= p.level)
      .sort((a, b) => b.attackBonus - a.attackBonus)[0];
    p.inventory[0] = { item: item.id, quantity: 1 };
    p.equipment.weapon = 1;
  }
  return p;
}
function monster(town: Town, at: Point, health = 100) {
  const m = new Monster(town.nextMonster++, 0, { ...at });
  m.home = { ...at };
  m.health = m.vigor = health;
  m.raider = true;
  m.ready = town.clock() + 1000;
  town.beasts.push(m);
  return m;
}
function step(town: Town, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 10); ++i) {
    town.wildlifeDay = town.days;
    town.advance(0.1);
  }
}

describe('hold position', () => {
  it('stands, strikes what comes into reach and never chases', () => {
    const town = fixture(),
      p = resident(town, point(20, 20), Calling.Warrior, 'sword'),
      far = monster(town, point(26, 20));
    far.raider = false;
    expect(town.orderHold([p.id])).toBe(1);
    expect(p.holding).toBe(true);
    step(town, 2);
    expect(p.position).toEqual(point(20, 20));
    expect(far.health).toBe(100);
    far.position = point(20.7, 20);
    far.angry = true;
    step(town, 1.2);
    expect(far.health).toBeLessThan(100);
    expect(p.activity).toBe(Activity.Fighting);
    expect(distance(p.position, point(20, 20))).toBeLessThan(0.01);
    far.position = point(26, 20);
    far.angry = false;
    step(town, 1);
    expect(p.activity).toBe(Activity.Holding);
    expect(distance(p.position, point(20, 20))).toBeLessThan(0.01);
  });
});

describe('move orders share the clicked destination', () => {
  it.each(['orderMove', 'orderAttackMove'] as const)('%s gathers at one point in arrival order with room to stand', (order) => {
    const town = fixture(), destination = point(26.4, 22.1);
    town.scheduleAutomatic = () => false; // Observe the rally before any new settlement job.
    const group = [
      resident(town, point(22, 22), Calling.Mage, 'staff'),
      resident(town, point(19, 21), Calling.Warrior, 'sword'),
      resident(town, point(19, 23), Calling.Bard),
      resident(town, point(19, 22), Calling.Settler, 'spear'),
      resident(town, point(20, 21), Calling.Ranger, 'bow'),
      resident(town, point(20, 23), Calling.Cleric, 'mace'),
    ];
    town[order](group.map(p => p.id), destination);
    for (const p of group) {
      expect(p.goal).toEqual(destination);
      expect(p.path.at(-1)).toEqual(destination);
    }
    for (let i = 0; i < 150 && group.some(p => p.moving()); ++i) step(town, .1);
    expect(group.every(p => !p.moving())).toBe(true);
    // Whoever gets there first can stand on the click, irrespective of their weapon.
    expect(distance(group[0].position, destination)).toBeLessThan(.04);
    for (const [i, member] of group.entries()) {
      expect(distance(member.position, destination)).toBeLessThan(1.5);
      for (const other of group.slice(i + 1)) expect(distance(member.position, other.position)).toBeGreaterThan(.4);
    }
  });
  it('keeps the shared click beyond a narrow pass and gathers on the far side', () => {
    const town = fixture();
    town.scheduleAutomatic = () => false;
    for (let y = 0; y < town.world.height(); ++y)
      if (y !== 20) town.world.at(22, y).terrain = Terrain.Water;
    town.grid.rebuild(town.world, town.network, []);
    const destination = point(26.5, 20.5);
    const group = Array.from({ length: 14 }, (_, i) =>
      resident(town, point(16 + i % 4, 18 + Math.floor(i / 4)), Calling.Settler));
    town.orderMove(group.map(p => p.id), destination);
    for (let i = 0; i < 250 && group.some(p => p.moving()); ++i) step(town, .1);
    for (const [i, p] of group.entries()) {
      expect(p.moving()).toBe(false);
      expect(p.position.x).toBeGreaterThan(23);
      expect(distance(p.position, destination)).toBeLessThan(1.6);
      expect(p.goal).toEqual(destination);
      for (const other of group.slice(i + 1)) expect(distance(p.position, other.position)).toBeGreaterThan(.4);
    }
  });
  it('makes a spear thrust hand to hand: its blow is not a shot', () => {
    const town = fixture(),
      p = resident(town, point(20, 20), Calling.Warrior, 'spear'),
      foe = monster(town, point(21.2, 20)),
      behind = monster(town, point(22.2, 20));
    town.roll = () => 0.99;
    town.strike(p, foe);
    const hits = town.hits().filter((hit) => hit.attacker === p.id);
    expect(hits.map((hit) => [hit.ranged, hit.primary])).toEqual([[false, true]]);
    expect(behind.health).toBe(100);
  });
  it('sends a single resident to the exact point', () => {
    const town = fixture(),
      p = resident(town, point(10, 10), Calling.Warrior, 'sword');
    town.orderAttackMove([p.id], point(20.3, 14.6));
    expect(p.path.at(-1)).toEqual(point(20.3, 14.6));
  });
});


it('keeps the shared destination through a save while the archer stops to shoot', () => {
  const town = fixture(), goal = point(25, 20);
  const archer = resident(town, point(20, 20), Calling.Ranger, 'bow');
  const guard = resident(town, point(19.5, 20), Calling.Warrior, 'sword');
  archer.abilityAuto = archer.abilityAuto2 = 0;
  const foe = monster(town, point(20, 22));
  town.orderMove([guard.id, archer.id], goal);
  // The arrow is loosed on the draw's contact and lands a flight later.
  step(town, 1);
  expect(archer.activity).toBe(Activity.Fighting);
  expect(foe.health).toBeLessThan(100);
  expect(guard.activity).toBe(Activity.Moving);

  const loaded = decodeTown(encodeTown(town), map => new Town(map, 48, true));
  const party = [loaded.person(guard.id)!, loaded.person(archer.id)!];
  for (const p of party) expect(p).toMatchObject({ goal, task: Activity.Moving, ordered: true, aggressive: false });
  loaded.creature(foe.id)!.health = 0;
  for (let i = 0; i < 150 && party.some(p => p.ordered); ++i) step(loaded, 0.1);
  for (const p of party) {
    expect(p.ordered).toBe(false);
    expect(distance(p.position, goal)).toBeLessThan(0.9);
  }
  expect(distance(party[0].position, party[1].position)).toBeGreaterThan(0.08);
});
