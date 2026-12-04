import { blowTempo } from '../../packages/engine/src/swing';
import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { DungeonKind, Layer, Terrain, makeTile, type Dungeon } from '../../packages/engine/src/world-types';
import { Activity, AnimalKind, Calling, Monster, Person, Race, Role } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { CombatCue, MonsterRank, combatRules } from '../../packages/engine/src/combat-events';
import { Boon, boon, boonOfWorld } from '../../packages/engine/src/gate-boons';
import { sealFloors } from '../../packages/engine/src/gate-seals';
import { breedOf, monsterBite } from '../../packages/engine/src/town-monsters';
import { animalSpec } from '../../packages/engine/src/wildlife';
import { separateMonsters, walkPath } from '../../packages/engine/src/monster-navigation';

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
  const town = new Town(map, 48),
    camp = new Building(0, Structure.Camp, point(12, 12), 0, 0);
  town.placed.push(camp);
  town.nextId = 1;
  town.migrateSettlements();
  Object.assign(town.stock(), new Resources(200, 60, 60, 60, 0, 60, 20, 20));
  town.folk = [];
  town.nextPerson = 0;
  town.editHour(12);
  town.wildlifeDay = town.days;
  town.tick(0);
  return { town, camp };
}
function resident(town: Town, at: Point, calling = Calling.Settler, name = `R${town.nextPerson}`) {
  const p = new Person(town.nextPerson++, name, Role.Resident, calling, Race.Human, 0, { ...at });
  p.home = p.village = 0;
  p.food = p.rest = p.health = p.hydration = 1;
  p.stress = 0;
  town.folk.push(p);
  p.activity = p.task = Activity.Idle;
  p.until = town.time;
  return p;
}
function monster(town: Town, at: Point, health = 100) {
  const foe = new Monster(town.nextMonster++, 0, { ...at });
  foe.home = { ...foe.position };
  foe.health = foe.vigor = health;
  foe.raider = true;
  foe.ready = town.time + 1000;
  town.beasts.push(foe);
  return foe;
}
function equip(p: Person, slot: 'weapon' | 'offhand', item: string) {
  const index = p.inventory.findIndex((stack) => !stack);
  p.inventory[index] = { item, quantity: 1 };
  p.equipment[slot] = index + 1;
  p.level = Math.max(p.level, 3);
}
const cues = (town: Town, cue: CombatCue) => town.combatEvents().filter((event) => event.cue === cue);
/** Seals a gate whose world grants the boon, adding one to the map if none fits. */
function grant(town: Town, which: Boon) {
  const sites = town.map().dungeons();
  for (const kind of [DungeonKind.Cave, DungeonKind.Crypt, DungeonKind.Portal, DungeonKind.Ruin])
    for (const origin of [point(2, 2), point(2, 44), point(44, 2), point(44, 44), point(24, 2), point(24, 44)]) {
      const site: Dungeon = { name: 'Sealed gate', kind, origin, discovered: false };
      if (boonOfWorld(town.map().destination(site)) !== which) continue;
      sites.push(site);
      town.depth = sites.map((other, index) => (index === sites.length - 1 ? sealFloors : (town.depth[index] ?? 0)));
      expect(boon(town, which)).toBe(true);
      return;
    }
  throw new Error('no gate for that boon');
}

describe('monster body spacing', () => {
  it('separates bodies across adjacent strips and picks up a replacement with the same slot and id', () => {
    const { town } = fixture();
    const anchor = monster(town, point(30, 20)), left = monster(town, point(20, 20.43)),
      right = monster(town, point(20, 20.46));
    for (const body of [anchor, left, right]) body.rank = MonsterRank.Swarmer;
    separateMonsters(town, 0.05);
    expect(left.position.y).toBeLessThan(20.43);
    expect(right.position.y).toBeGreaterThan(20.46);
    const oldPosition = { ...right.position };
    const fresh = new Monster(right.id, 0, point(20, left.position.y + 0.01));
    fresh.rank = MonsterRank.Swarmer;
    town.beasts[town.beasts.indexOf(right)] = fresh;
    const start = { ...fresh.position };
    separateMonsters(town, 0.05);
    expect(fresh.position.y).toBeGreaterThan(start.y);
    expect(right.position).toEqual(oldPosition);
  });

  it('gives heavy fighters more ground and leaves a den where it stands', () => {
    const { town } = fixture();
    const gaps = [MonsterRank.Swarmer, MonsterRank.Grunt, MonsterRank.Brute].map((rank, row) => {
      const center = point(20, 20 + 3 * row);
      const den = monster(town, center), fighter = monster(town, point(center.x + 0.02, center.y));
      den.rank = MonsterRank.Den;
      fighter.rank = rank;
      for (let i = 0; i < 30; ++i) separateMonsters(town, 0.05);
      expect(den.position).toEqual(center);
      return distance(den.position, fighter.position);
    });
    expect(gaps[1] - gaps[0]).toBeGreaterThan(0.04);
    expect(gaps[2] - gaps[1]).toBeGreaterThan(0.07);
  });

  it('walks around a defender on a crowded march while keeping its raid waypoint', () => {
    const { town, camp } = fixture();
    const defender = resident(town, point(22, 20));
    const raider = monster(town, point(20, 20));
    raider.prey = camp.id;
    const waypoint = point(26, 20);
    raider.path = [waypoint];
    let closest = Infinity;
    for (let i = 0; i < 80; ++i) {
      walkPath(raider, 0.1);
      separateMonsters(town, 0.05);
      closest = Math.min(closest, distance(raider.position, defender.position));
    }
    expect(closest).toBeGreaterThan(0.5);
    expect(raider.position).toEqual(waypoint);
  });
});


describe('blows', () => {
  it('lands a critical blow for double damage', () => {
    const { town } = fixture(),
      p = resident(town, point(15, 15)),
      foe = monster(town, point(15.5, 15));
    const blow = town.blowStrength(p);
    town.roll = () => 0;
    town.strike(p, foe);
    expect(foe.health).toBeCloseTo(100 - blow * combatRules.critDamage * blowTempo(), 4);
    expect(town.hits().at(-1)).toMatchObject({ crit: true, attacker: p.id });
    expect(cues(town, CombatCue.Crit)[0]).toMatchObject({ person: p.id, creature: foe.id });
    town.roll = () => 0.15;
    p.ready = 0;
    town.strike(p, foe);
    expect(town.hits().at(-1)!.crit).toBeUndefined();
    const ranger = resident(town, point(16, 15), Calling.Ranger);
    town.strike(ranger, foe);
    expect(town.hits().at(-1)!.crit).toBe(true);
  });
  it('turns a monster blow aside with a shield', () => {
    const { town } = fixture(),
      p = resident(town, point(15, 15), Calling.Warrior),
      beast = monster(town, point(15.5, 15)),
      breed = breedOf(DungeonKind.Cave);
    equip(p, 'offhand', 'shield');
    town.roll = () => 0;
    monsterBite(town, beast, p, breed);
    expect(p.health).toBe(1);
    expect(town.hits().at(-1)).toMatchObject({ blocked: true, damage: 0, person: p.id });
    expect(cues(town, CombatCue.Block)[0]).toMatchObject({ person: p.id, creature: beast.id });
    town.roll = () => 0.9;
    monsterBite(town, beast, p, breed);
    expect(p.health).toBeLessThan(1);
  });
  it('counts kills and levels', () => {
    const { town } = fixture(),
      p = resident(town, point(15, 15));
    const foe = monster(town, point(15.5, 15), 0.5);
    foe.raider = false;
    town.strike(p, foe);
    town.stir(0.1);
    expect(p.kills).toBe(1);
    expect(town.chronicle.monstersSlain).toBe(1);
    expect(cues(town, CombatCue.Kill)[0]).toMatchObject({ person: p.id, creature: foe.id });
    town.rewardExperience(p, 1000);
    expect(cues(town, CombatCue.LevelUp).at(-1)).toMatchObject({ person: p.id, amount: p.level });
  });
  it('gives a released monster its full health', () => {
    const { town } = fixture();
    town.open[0] = 1;
    town.releaseMonster(point(30, 30));
    expect(town.monsters()[0].vigor).toBe(town.monsters()[0].health);
  });
});


describe('world boons', () => {
  it('Valor, Lore and Ember strengthen blows, learning and crits', () => {
    const { town } = fixture(),
      p = resident(town, point(15, 15)),
      foe = monster(town, point(15.5, 15)),
      blow = town.blowStrength(p);
    grant(town, Boon.Valor);
    expect(town.blowStrength(p)).toBeCloseTo(blow * 1.1, 4);
    grant(town, Boon.Lore);
    town.rewardExperience(p, 20);
    expect(p.experience).toBe(25);
    town.roll = () => 0.15;
    town.strike(p, foe);
    expect(town.hits().at(-1)!.crit).toBeUndefined();
    grant(town, Boon.Ember);
    p.ready = 0;
    town.strike(p, foe);
    expect(town.hits().at(-1)!.crit).toBe(true);
  });
  it('Bulwark halves the damage monsters do to buildings', () => {
    const { town } = fixture(),
      hut = new Building(town.nextId++, Structure.Tent, point(30, 30), 0, 0),
      beast = monster(town, point(30, 30));
    hut.village = 0;
    town.placed.push(hut);
    beast.ready = 0;
    town.wreck(beast, 0.1);
    const plain = 1 - hut.health;
    hut.health = 1;
    beast.ready = 0;
    grant(town, Boon.Bulwark);
    town.wreck(beast, 0.1);
    expect(1 - hut.health).toBeCloseTo(plain / 2, 5);
  });
  it('Plenty brings more food home from a hunt', () => {
    const { town } = fixture(),
      hunt = (plenty: boolean) => {
        if (plenty) grant(town, Boon.Plenty);
        const chicken = new Monster(town.nextMonster++, -1, point(20, 20));
        chicken.animal = AnimalKind.Cow;
        chicken.health = 0;
        town.animals.push(chicken);
        const before = town.stock(0).food;
        town.stirWildlife(0.1);
        return town.stock(0).food - before;
      };
    expect(hunt(false)).toBe(animalSpec(AnimalKind.Cow).food);
    expect(hunt(true)).toBe(Math.round(animalSpec(AnimalKind.Cow).food * 1.25));
  });
});
