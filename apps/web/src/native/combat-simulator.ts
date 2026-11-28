import { MonsterRank } from '../../../../packages/engine/src/combat-events';
import { point, project } from '../../../../packages/engine/src/geometry';
import { rankMonster } from '../../../../packages/engine/src/monster-ranks';
import { Calling, Monster, Race, Role } from '../../../../packages/engine/src/person';
import { Town } from '../../../../packages/engine/src/town';
import { breedOf } from '../../../../packages/engine/src/town-monsters';
import { WorldMap } from '../../../../packages/engine/src/world-map';
import { DungeonKind, Layer, makeTile } from '../../../../packages/engine/src/world-types';
import type { GameRuntime } from './game-runtime';

export const combatScenarios = {
  duel: { label: 'Duel', residents: 1, monsters: 1, next: 'skirmish' },
  skirmish: { label: 'Skirmish', residents: 3, monsters: 8, next: 'horde' },
  horde: { label: 'Horde', residents: 6, monsters: 60, next: 'duel' },
} as const;
export type CombatScenario = keyof typeof combatScenarios;

const fieldSize = 32;
const fighters = [
  [Calling.Warrior, 'flint-sword'],
  [Calling.Ranger, 'bow'],
  [Calling.Mage, 'staff'],
  [Calling.Warrior, 'flint-spear'],
  [Calling.Cleric, 'mace'],
  [Calling.Bard, 'wooden-club'],
] as const;

function battlefield(): WorldMap {
  const map = new WorldMap();
  map.columns = map.rows = fieldSize;
  map.mapSeed = 5;
  map.laidOut = false;
  map.origin = point(13, 16);
  map.tiles = Array.from({ length: fieldSize * fieldSize }, makeTile);
  const samples = (WorldMap.resolution * fieldSize + 1) ** 2;
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(samples).fill(0.45));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  const cave = point(24, 14);
  map.sites.push({ name: 'Cave', kind: DungeonKind.Cave, origin: cave, discovered: true });
  for (let y = cave.y; y < cave.y + 2; ++y)
    for (let x = cave.x; x < cave.x + 2; ++x) map.at(x, y).dungeon = 0;
  map.reveal(fieldSize / 2, fieldSize / 2, fieldSize);
  return map;
}

/** A fresh, seeded encounter. Once both sides are on the field the ordinary combat engine takes over. */
export function createCombatTown(scenario: CombatScenario = 'skirmish'): Town {
  const town = new Town(battlefield(), fieldSize, false), { residents, monsters } = combatScenarios[scenario];
  town.wildlifeDay = town.days;
  town.editHour(12);
  for (let i = 0; i < residents; ++i) {
    const [calling, weapon] = fighters[i];
    const at = point(14 - Math.floor(i / 3), 16 + (i % 3 - (Math.min(residents, 3) - 1) / 2));
    const person = town.makePerson(Role.Resident, calling, at, Race.Human);
    person.level = 8;
    person.food = person.rest = person.hydration = 1;
    person.autoMode = false;
    person.inventory[0] = { item: weapon, quantity: 1 };
    person.equipment.weapon = 1;
    town.folk.push(person);
  }
  const enemy = point(18, 16), width = Math.ceil(Math.sqrt(monsters));
  for (let i = 0; i < monsters; ++i) {
    const row = Math.floor(i / width);
    const across = i % width - (Math.min(width, monsters - row * width) - 1) / 2;
    const at = point(enemy.x + row * 0.58, enemy.y + across * 0.72);
    const beast = new Monster(town.nextMonster++, 0, at);
    beast.home = { ...at };
    beast.angry = true;
    beast.health = breedOf(DungeonKind.Cave).health;
    const kind = i % 6 === 5 ? MonsterRank.Brute : i % 6 === 0 ? MonsterRank.Grunt : MonsterRank.Swarmer;
    town.beasts.push(rankMonster(beast, kind));
  }
  town.orderAttackMove(town.people().map(person => person.id), enemy);
  return town;
}

export function frameCombat(game: Pick<GameRuntime, 'state' | 'setView'>, width: number, height: number): void {
  const town = game.state(), toolbarBottom = 104, margin = 12;
  const usableWidth = width - 2 * margin, usableHeight = height - toolbarBottom - margin;
  const units = [...town.people(), ...town.monsters()];
  if (!units.length || usableWidth <= 0 || usableHeight <= 0) return;

  const feet = units.map(({ position }) => project(position.x, position.y));
  const xs = feet.map(p => p.x), ys = feet.map(p => p.y);
  // The weapon, crown of the head and shadow all extend beyond the projected feet.
  const left = Math.min(...xs) - 22, right = Math.max(...xs) + 22;
  const top = Math.min(...ys) - 34, bottom = Math.max(...ys) + 6;
  const zoom = Math.min(2.5, usableWidth / (right - left), usableHeight / (bottom - top));
  game.setView({
    x: (left + right) / 2,
    y: (top + bottom) / 2 - (toolbarBottom - margin) / (2 * zoom),
    zoom,
  });
}
