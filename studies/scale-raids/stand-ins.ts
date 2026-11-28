// Stand-ins for the tree children until the unit itself lands: ordinary residents of the tree-born race with about
// a third of a resident's health and blow.
import { Town } from '../../packages/engine/src/town';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Building } from '../../packages/engine/src/town-models';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { Calling, Monster, Person, Race, Role } from '../../packages/engine/src/person';
import { add, point, rotated, type Point } from '../../packages/engine/src/geometry';
import { isSprout } from '../../packages/engine/src/sprouts';
import { sealable } from '../../packages/engine/src/gate-seals';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { rankMonster } from '../../packages/engine/src/monster-ranks';

export const standIn = { health: 1 / 3, blow: 1 / 3 };

/** A settlement with a finished camp and nothing else: on a plain small map, or with Odin on the founding shore. */
export function settlement(seed = 5, size = 96, shore = false) {
  const town = shore ? newOdinTown(seed) : new Town(seed, size, false),
    camp = new Building(0, Structure.Camp, town.grid.nearestWalkable(add(town.map().camp(), point(shore ? 3 : 0, 0))), 0, 0);
  camp.village = 0;
  town.placed.push(camp);
  town.nextId = 1;
  town.foundSettlement(0);
  Object.assign(town.stock(0), new Resources(400, 200, 200, 200, 0, 200, 50, 50));
  const blow = town.blowStrength.bind(town), power = town.power.bind(town);
  town.blowStrength = (p: Person) => blow(p) * (isSprout(p) ? standIn.blow : 1);
  town.power = (p: Person) => power(p) * (isSprout(p) ? standIn.blow : 1);
  town.tick(0);
  return { town, camp };
}
export function addStandIn(town: Town, at: Point, calling = Calling.Warrior): Person {
  const p = town.makePerson(Role.Resident, calling, town.grid.nearestWalkable(at), Race.TreeBorn);
  p.home = -1;
  p.village = 0;
  p.autoMode = false;
  p.health = standIn.health;
  town.folk.push(p);
  return p;
}
/** Stand-ins never tire, hunger or heal past their small health. */
export function keepStandIns(town: Town): void {
  for (const p of town.folk) {
    if (!isSprout(p)) continue;
    p.food = p.rest = p.hydration = 1;
    p.stress = 0;
    // Tree children are flat: no levels.
    p.level = 1;
    p.experience = 0;
    if (p.health > standIn.health) p.health = standIn.health;
  }
}
export function ring(town: Town, centre: Point, count: number, radius: number, add_: (at: Point, i: number) => void): void {
  for (let i = 0; i < count; ++i) {
    const spread = radius * Math.sqrt((i + 1) / count);
    add_(town.grid.nearestWalkable(add(centre, rotated(point(spread, 0), i * 2.39996))), i);
  }
}
export const firstPlace = (town: Town): number => town.map().dungeons().findIndex((site) => sealable(site));
export function addRaider(town: Town, gate: number, at: Point, seat: Building, rank = MonsterRank.Swarmer): Monster {
  const beast = new Monster(town.nextMonster++, gate, town.grid.nearestWalkable(at));
  beast.raider = true;
  beast.home = { ...beast.position };
  beast.prey = seat.id;
  beast.health = 3;
  beast.strength = 0.1;
  rankMonster(beast, rank);
  town.beasts.push(beast);
  return beast;
}
export function addTower(town: Town, camp: Building, index: number): Building {
  const at = town.grid.nearestWalkable(add(camp.center, rotated(point(4.5, 0), 0.8 + index * (Math.PI / 2))));
  const tower = new Building(town.nextId++, Structure.Watchtower, at, 0, 0);
  tower.village = 0;
  town.placed.push(tower);
  ++town.changes;
  return tower;
}
