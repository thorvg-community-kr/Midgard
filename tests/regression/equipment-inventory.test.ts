import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { makeTile, Terrain, Layer, DungeonKind } from '../../packages/engine/src/world-types';
import { Person, Role, Calling, Race, Activity, Monster, experienceForLevel, experienceForLevels } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { point } from '../../packages/engine/src/geometry';
import { addInventory } from '../../packages/engine/src/equipment';
import { encodeTown, decodeTown } from '../../packages/engine/src/save-game';
import { levelVariant } from '../../packages/engine/src/craft-stations';
import { digest } from '../../packages/engine/src/save-archive';

function fixture(withWeaponSchools = false) {
  const map = new WorldMap();
  map.columns = map.rows = 32;
  map.mapSeed = 5;
  map.origin = point(12, 12);
  map.tiles = Array.from({ length: 1024 }, () => ({ ...makeTile(), terrain: Terrain.Grass, revealed: true }));
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(65 * 65).fill(0.4));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  map.reveal(16, 16, 100);
  const town = new Town(map, 32),
    camp = new Building(0, Structure.Camp, point(12, 12), 0, 0),
    smith = new Building(1, Structure.Weaponsmith, point(18, 12), 0, 0),
    armorer = new Building(2, Structure.Armorer, point(18, 17), 0, 0),
    bench = new Building(3, Structure.Workbench, point(8, 17), 0, 0);
  camp.village = smith.village = armorer.village = bench.village = 0;
  // Both stations at their top level, so every recipe can be made here.
  smith.variant = bench.variant = levelVariant(3);
  town.placed = [camp, smith, armorer, bench];
  town.nextId = 4;
  if (withWeaponSchools) {
    for (const [i, kind] of [Structure.TrainingYard, Structure.Watchtower, Structure.MageTower].entries()) {
      const school = new Building(town.nextId++, kind, point(24, 10 + 4 * i), 0, 0);
      school.village = 0;
      town.placed.push(school);
    }
  }
  town.migrateSettlements();
  Object.assign(town.stock(), new Resources(100, 60, 60, 60, 20, 60, 20, 20));
  const person = new Person(0, 'Craftsperson', Role.Resident, Calling.Settler, Race.Human, 5, camp.door());
  person.home = person.village = 0;
  person.autoMode = false;
  person.food = person.rest = person.health = person.hydration = 1;
  town.folk = [person];
  town.nextPerson = 1;
  town.changes++;
  town.tick(0);
  town.orderStop([0]);
  return { town, person, camp, smith, armorer, bench };
}
function advance(town: Town, seconds: number) {
  for (let i = 0; i < Math.ceil(seconds * 20); ++i) town.advance(0.05);
}

describe('owned equipment, personal inventory and crafting', () => {
  it('levels improve vitality while unarmed attack stays at one', () => {
    const { town, person } = fixture();
    person.gear = 3;
    const foe = new Monster(0, -1, point(13, 13));
    foe.health = 100;
    town.strike(person, foe);
    const first = 100 - foe.health;
    person.gainExperience(2_000_000);
    expect(person.level).toBe(Person.maximumLevel);
    expect(person.vitalityMultiplier()).toBeGreaterThan(1);
    town.strike(person, foe);
    // A bare blow, at the tempo's lighter weight (`blowTempo`).
    expect(first).toBe(0.75);
    expect(100 - first - foe.health).toBe(first);
    expect(town.power(person)).toBe(1);
  });
  it('trains veterans in late raids while each scout still teaches a new recruit only a little', () => {
    const { town, person: veteran } = fixture();
    town.world.sites = Array.from({ length: 8 }, (_, i) =>
      ({ kind: DungeonKind.Cave, origin: point(4 + i * 3, 4), discovered: true, name: 'Old cave' }));
    veteran.level = 75;
    const recruit = town.makePerson(Role.Resident, Calling.Warrior, veteran.position);
    recruit.activity = Activity.Fighting;
    town.folk.push(recruit);
    const killRaider = (id: number, level: number) => {
      const scout = new Monster(id, 7, veteran.position);
      scout.raider = true;
      scout.rank = MonsterRank.Swarmer;
      scout.level = level;
      scout.vigor = scout.health = 1;
      town.hurtCreature(scout, scout.health, veteran);
    };
    killRaider(0, 16);
    const early = veteran.experience;
    expect(early).toBeGreaterThan(0);
    recruit.experience = 0;
    town.depth = [3, 3, 3, 3, 3, 3, 3, 0];
    killRaider(1, 16);
    const late = veteran.experience - early;
    expect(late).toBeGreaterThan(10 * early);
    expect(late).toBeLessThan(veteran.experienceToNextLevel() / 100);
    expect(recruit.level).toBe(1);
    expect(recruit.experience).toBeGreaterThan(0);
    expect(recruit.experience).toBeLessThan(recruit.experienceToNextLevel() / 10);
    killRaider(2, 1);
    expect(veteran.experience).toBe(early + late + 3);
  });
  it('rewards a trained settler through the final dungeon tier and saves the higher level', () => {
    const { town, person } = fixture();
    person.level = 80;
    person.gainExperience(experienceForLevels(80, 5));
    expect([person.level, person.experience]).toEqual([85, 0]);
    person.gainExperience(experienceForLevel(85) - 1);
    const encoded = encodeTown(town);
    expect(encoded.startsWith('GoldFantasy-save\n1b000000')).toBe(true);
    const loaded = decodeTown(encoded, map => new Town(map, 32, true))!;
    expect(loaded.person(person.id)).toMatchObject({ level: 85, experience: experienceForLevel(85) - 1 });
    for (let n = 85; n < 100; n++) person.gainExperience(experienceForLevel(n));
    expect([person.level, person.experience]).toEqual([100, 0]);
  });
  it('hits a resident only after an explicit Attack and identifies the attacker in the visual event', () => {
    const { town, person } = fixture(),
      other = new Person(
        1,
        'Ally',
        Role.Resident,
        Calling.Settler,
        Race.Human,
        6,
        point(person.position.x + 0.4, person.position.y),
      );
    other.home = other.village = 0;
    // Companions cannot be attacked; a resident of another settlement can.
    other.faction = 1;
    other.autoMode = false;
    other.food = other.rest = other.hydration = 1;
    town.folk.push(other);
    town.nextPerson = 2;
    advance(town, 2);
    expect(other.health).toBe(1);
    expect(town.orderAttackPerson([0], 1)).toBe(true);
    advance(town, 0.2);
    expect(other.health).toBeLessThan(1);
    const hit = town.hits().at(-1)!;
    expect(hit.person).toBe(1);
    expect(hit.attacker).toBe(0);
    expect(hit.onPerson).toBe(true);
    expect(person.task).toBe(Activity.Fighting);
  });
  it('validates inventory on write and rejects tampered stack quantities on read', () => {
    const { town, person } = fixture();
    addInventory(person, 'axe');
    const encoded = encodeTown(town),
      bytes = Buffer.from(encoded.split('\n')[1], 'hex'),
      payload = bytes.subarray(0, -8),
      at = payload.indexOf(Buffer.from([3, 0, 0, 0, 97, 120, 101]));
    expect(at).toBeGreaterThan(0);
    payload.writeInt32LE(2, at + 7);
    bytes.writeBigUInt64LE(digest(payload), bytes.length - 8);
    expect(() =>
      decodeTown('GoldFantasy-save\n' + bytes.toString('hex'), (map) => new Town(map, 32, true)),
    ).toThrow(/inventory/i);
    person.inventory[0]!.quantity = 2;
    expect(() => encodeTown(town)).toThrow(/inventory/i);
  });
  it('leaves old empty-inventory archives on the historical format and does not grant gear on load', () => {
    const town = new Town(5, 32),
      encoded = encodeTown(town);
    expect(encoded.startsWith('GoldFantasy-save\n07000000')).toBe(true);
    expect(encodeTown(decodeTown(encoded, (map) => new Town(map, 32, true)))).toBe(encoded);
  });
});
