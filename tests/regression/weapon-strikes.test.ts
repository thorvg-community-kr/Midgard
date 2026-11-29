import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { DungeonKind, Layer, Terrain, makeTile } from '../../packages/engine/src/world-types';
import { Activity, AnimalKind, Calling, Monster, Person, Race, Role } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { point, type Point } from '../../packages/engine/src/geometry';
import { StrikeKind, strikeOf } from '../../packages/engine/src/strike-kind';
import { attackReach, itemCatalog } from '../../packages/engine/src/equipment';
import { landBlow } from './fixtures/land-blow';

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
  town.tick(0);
  // No crits: every blow lands as its shape says.
  town.roll = () => 0.99;
  return town;
}
function fighter(town: Town, at: Point, calling: Calling, visual: string | null) {
  const p = new Person(town.nextPerson++, `R${town.nextPerson}`, Role.Resident, calling, Race.Human, 0, { ...at });
  p.home = p.village = 0;
  p.food = p.rest = p.health = p.hydration = 1;
  p.level = 5;
  p.stress = 0;
  p.activity = p.task = Activity.Idle;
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
function foe(town: Town, at: Point) {
  const m = new Monster(town.nextMonster++, 0, { ...at });
  m.home = { ...at };
  m.health = m.vigor = 100;
  m.angry = true;
  m.ready = town.clock() + 1000;
  town.beasts.push(m);
  return m;
}
describe('the weapon in hand shapes the blow', () => {
  it('maps weapon shapes to strikes, and tools or bare hands to one target', () => {
    expect(strikeOf('sword').kind).toBe(StrikeKind.Single);
    expect(strikeOf('mace').kind).toBe(StrikeKind.Crush);
    expect(strikeOf('bow').kind).toBe(StrikeKind.Single);
    expect(strikeOf('staff').kind).toBe(StrikeKind.Splash);
    expect(strikeOf('axe').kind).toBe(StrikeKind.Single);
    expect(strikeOf(null).kind).toBe(StrikeKind.Single);
  });
  it.each(['sword', 'spear', 'mace', 'bow'])('hits only the marked foe in a crowd with a %s', (weapon) => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Warrior, weapon),
      beside = foe(town, point(20.7, 20.3)),
      target = foe(town, point(20.8, 20)),
      behind = foe(town, point(21, 20));
    town.strike(p, target);
    expect(100 - target.health).toBeCloseTo(town.blowStrength(p), 4);
    expect([beside.health, behind.health]).toEqual([100, 100]);
    expect(town.hits().filter(hit => hit.attacker === p.id)).toHaveLength(1);
    expect(p.swingAt).toBe(town.clock());
  });
  it('lets a mace stagger its target, delaying its next bite', () => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Cleric, 'mace'),
      target = foe(town, point(20.8, 20)),
      other = foe(town, point(20.8, 20.6));
    target.ready = other.ready = town.clock();
    town.strike(p, target);
    expect(target.ready).toBeCloseTo(town.clock() + strikeOf('mace').stagger, 5);
    expect(other.health).toBe(100);
    expect(town.hits().at(-1)).toMatchObject({ strike: StrikeKind.Crush, primary: true });
  });
  it('lets a staff bolt splash those around its target', () => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Mage, 'staff'),
      target = foe(town, point(22, 20)),
      around = [foe(town, point(22.6, 20)), foe(town, point(22, 20.7)), foe(town, point(21.5, 19.5))],
      beyond = foe(town, point(23.5, 20));
    town.strike(p, target);
    expect(around.every((m) => m.health < 100)).toBe(true);
    expect(beyond.health).toBe(100);
    for (const m of around) expect(100 - m.health).toBeCloseTo(town.blowStrength(p) * strikeOf('staff').share, 4);
  });
  it('lets bare hands and tools strike one target', () => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Settler, null),
      target = foe(town, point(20.6, 20)),
      beside = foe(town, point(20.6, 20.5));
    town.strike(p, target);
    expect(beside.health).toBe(100);
    expect(town.hits().at(-1)).toMatchObject({ strike: StrikeKind.Single, primary: true });
  });
  it.each([
    [null, 0.55, 0.25], ['mace', 0.75, 0.45], ['sword', 0.8, 0.55], ['spear', 1.2, 0.7],
    ['bow', 3.5, 2.1], ['staff', 3.2, 2.1],
  ] as const)('holds fire until the target is within reach of %s', (weapon, far, near) => {
    const town = fixture(), p = fighter(town, point(20, 20), Calling.Warrior, weapon);
    // Across the screen, a tile is at its widest and a gap between the two bodies is easiest to see.
    const at = (gap: number) => point(20 + gap / Math.SQRT2, 20 - gap / Math.SQRT2);
    const target = foe(town, at(far));
    town.orderHold([p.id]);
    town.fight(p, 0.05);
    expect(target.health).toBe(100);
    expect(p.swingAt).toBe(-1);
    target.position = at(near);
    town.fight(p, 0.05);
    landBlow(town, p);
    expect(target.health).toBeLessThan(100);
  });
  it.each(['bow', 'staff'])('stops a Move to shoot with a %s and resumes when the target leaves reach', (weapon) => {
    const town = fixture(), start = point(20, 20), goal = point(28, 20);
    const p = fighter(town, start, Calling.Settler, weapon), reach = attackReach(p);
    const target = foe(town, point(start.x + reach + 0.25, start.y));
    town.orderMove([p.id], goal);
    town.fight(p, 0.05);
    expect(p.activity).toBe(Activity.Moving);
    expect(target.health).toBe(100);
    town.walk(p, 0.5);
    const firingSpot = { ...p.position };
    town.fight(p, 0.05);
    landBlow(town, p);
    expect(p.activity).toBe(Activity.Fighting);
    expect(p.moving()).toBe(false);
    expect(town.hits().at(-1)).toMatchObject({ creature: target.id, ranged: true });
    expect(p.task).toBe(Activity.Moving);
    expect(p.goal).toEqual(goal);
    target.position = point(firingSpot.x, firingSpot.y + reach + 0.25);
    town.fight(p, 0.05);
    expect(p.activity).toBe(Activity.Moving);
    expect(p.path.at(-1)).toEqual(goal);
    expect(p.position).toEqual(firingSpot);
  });
  it('passes hidden enemies, sheltered monsters, peaceful giants and livestock during a ranged Move', () => {
    const town = fixture(), p = fighter(town, point(20, 20), Calling.Settler, 'bow');
    town.world.seen = [];
    town.reveal(20, 20, 1);
    const hidden = foe(town, point(22, 20));
    const sheltered = foe(town, point(20.5, 20));
    sheltered.insideLair = true;
    const giant = foe(town, point(20.6, 20));
    giant.race = Race.Giant;
    giant.angry = false;
    const cow = new Monster(town.nextMonster++, -1, point(20.7, 20));
    cow.animal = AnimalKind.Cow;
    cow.angry = true;
    cow.pen = 1;
    town.animals.push(cow);
    town.orderMove([p.id], point(28, 20));
    town.fight(p, 0.05);
    expect(p.activity).toBe(Activity.Moving);
    expect(town.hits()).toHaveLength(0);
    town.reveal(22, 20, 1);
    town.fight(p, 0.05);
    expect(p.foe).toBe(hidden.id);
  });
  it('lets a shooting resident break contact with a fresh Move and engage again beyond the skirmish', () => {
    const town = fixture(), start = point(22, 20), goal = point(31, 20);
    const p = fighter(town, start, Calling.Ranger, 'bow'), reach = attackReach(p);
    const oldFoe = foe(town, point(start.x - reach + 0.2, start.y));
    town.orderMove([p.id], goal);
    town.fight(p, 0.05);
    expect(p.foe).toBe(oldFoe.id);
    const firstHit = oldFoe.health;
    town.orderMove([p.id], goal);
    town.fight(p, 0.05);
    expect(p.activity).toBe(Activity.Moving);
    expect(p.moving()).toBe(true);
    town.walk(p, 0.5);
    const next = foe(town, point(p.position.x + reach - 0.1, p.position.y));
    p.ready = town.clock();
    town.fight(p, 0.05);
    landBlow(town, p);
    expect(p.foe).toBe(next.id);
    expect(p.activity).toBe(Activity.Fighting);
    expect(next.health).toBeLessThan(100);
    expect(oldFoe.health).toBe(firstHit);
  });
  it('marks every bite with the monster’s swing time', () => {
    const town = fixture(),
      p = fighter(town, point(20, 20), Calling.Warrior, 'sword'),
      m = foe(town, point(20.65, 20));
    m.raider = true;
    m.ready = 0;
    town.orderHold([p.id]);
    p.ready = Infinity;
    town.advance(0.1);
    expect(m.swingAt).toBe(-1);
    for (let tick = 0; tick < 30 && m.swingAt < 0; ++tick) town.advance(0.05);
    expect(m.swingAt).toBeGreaterThan(0);
    expect(town.hits().some((hit) => hit.onPerson && hit.person === p.id)).toBe(true);
  });
});
