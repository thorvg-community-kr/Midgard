import { describe, expect, it } from 'vitest';
import * as rendering from '../../apps/web/src/native/game-render';
import { Town } from '../../packages/engine/src/town';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Building } from '../../packages/engine/src/town-models';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Calling, Monster, Race, Role } from '../../packages/engine/src/person';
import { gateOrder } from '../../packages/engine/src/gate-progression';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { dungeonStatus } from '../../packages/engine/src/dungeon-siege';
import { add, distance, point } from '../../packages/engine/src/geometry';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { rankMonster } from '../../packages/engine/src/monster-ranks';
import { monsterEntrance, raidAlarm } from '../../packages/engine/src/town-monsters';
import { odinOf } from '../../packages/engine/src/odin-identity';

/** Odin's new game with a finished camp and, when asked, tree children standing by it. */
function besiegedTown(children = 0) {
  const town = newOdinTown(5),
    camp = new Building(town.nextId++, Structure.Camp, town.grid.nearestWalkable(add(town.map().camp(), point(3, 0))), 0, 0);
  camp.village = 0;
  town.placed.push(camp);
  town.foundSettlement(camp.id);
  for (let i = 0; i < children; ++i) child(town, add(camp.center, point(2 + (i % 4) * 0.5, 2 + Math.floor(i / 4) * 0.5)));
  town.tick(0);
  return { town, camp, nearest: gateOrder(town)[0] };
}
function child(town: Town, at: { x: number; y: number }) {
  const p = town.makePerson(Role.Resident, Calling.Warrior, town.grid.nearestWalkable(at), Race.TreeBorn);
  p.autoMode = false;
  town.folk.push(p);
  return p;
}
/** The same camp held by residents: the game older saves and the title's village play. */
function residentTown() {
  const town = new Town(5, 176, true),
    camp = new Building(town.nextId++, Structure.Camp, town.grid.nearestWalkable(add(town.map().camp(), point(3, 0))), 0, 0);
  camp.village = 0;
  town.placed.push(camp);
  town.foundSettlement(camp.id);
  town.tick(0);
  return { town, camp, nearest: gateOrder(town)[0] };
}
const raiders = (town: Town) => town.monsters().filter((m) => m.raider && m.health > 0);
function run(town: Town, seconds: number) {
  for (let i = 0; i < seconds * 5; ++i) town.advance(0.2);
}
function raiderAt(town: Town, gate: number, at: { x: number; y: number }, seat: Building) {
  const beast = new Monster(town.nextMonster++, gate, town.grid.nearestWalkable(at));
  beast.raider = true;
  beast.home = { ...beast.position };
  beast.prey = seat.id;
  beast.health = 500;
  beast.strength = 40;
  town.beasts.push(rankMonster(beast, MonsterRank.Brute));
  return beast;
}

describe('raids that never stop', () => {
  it('leaves the first two days quiet and wakes the nearest place on the third', () => {
    const { town, nearest } = besiegedTown(4);
    run(town, 2 * 300 - 100);
    expect(town.days).toBe(1);
    expect(town.opened(nearest)).toBe(false);
    expect(raiders(town)).toHaveLength(0);
    run(town, 30);
    expect(town.days).toBe(2);
    expect(town.opened(nearest)).toBe(true);
  });
  it('sends a newly woken place\'s night wave first, then unannounced packs by day, and none in a game with residents', () => {
    const { town, nearest } = besiegedTown(4);
    town.days = 2;
    town.editHour(7.5);
    town.notices.length = 0;
    // The place wakes in the morning and keeps still through the day: the camp has it to make ready.
    run(town, 90);
    expect(town.opened(nearest)).toBe(true);
    expect(raiders(town)).toHaveLength(0);
    // Its first wave goes out at night; from the next morning it sends packs, a handful at first.
    while (town.raidedDay !== 2) run(town, 5);
    town.beasts = [];
    town.days = 3;
    town.editHour(5);
    // The wave cleared away is told as beaten off; the packs after it are told nothing.
    town.advance(0.2);
    town.notices.length = 0;
    const seen = new Set<number>();
    for (let i = 0; i < 100 * 5; ++i) {
      town.advance(0.2);
      for (const m of raiders(town)) seen.add(m.id);
    }
    // Still before the evening's warning.
    expect(town.dayFraction()).toBeLessThan(0.56);
    expect(seen.size).toBeGreaterThanOrEqual(3);
    expect(seen.size).toBeLessThanOrEqual(10);
    expect(town.notices.filter((text) => /pack|raid|wave/i.test(text))).toEqual([]);

    const old = residentTown();
    old.town.days = 2;
    old.town.editHour(7.5);
    run(old.town, 100);
    expect(old.town.opened(old.nearest)).toBe(true);
    expect(raiders(old.town)).toHaveLength(0);
  });
  it('warns of the night wave in the late afternoon and sends it a minute after the warning at the earliest', () => {
    const { town } = besiegedTown(4);
    town.days = 2;
    town.editHour(11);
    run(town, 20);
    expect(town.raidWarnedDay).not.toBe(2);
    // Warned at dusk, a few seconds before the dark: the wave still waits its minute.
    town.editHour(17.5);
    let warned = -1,
      left = -1;
    for (let i = 0; i < 120 * 10 && left < 0; ++i) {
      town.advance(0.1);
      if (warned < 0 && town.raidWarnedDay === 2) warned = town.time;
      if (town.raidedDay === 2) left = town.time;
    }
    expect(warned).toBeGreaterThan(0);
    expect(left - warned).toBeGreaterThanOrEqual(60);
    expect(left - warned).toBeLessThan(62);
  });
  it('cries "Raid!" for the night wave anywhere and for a pack only at the seat', () => {
    const { town, camp, nearest } = besiegedTown(4);
    town.days = 2;
    town.tick(0);
    // A pack on its way, far out: no cry.
    const far = raiderAt(town, nearest, monsterEntrance(town.map().dungeons()[nearest]), camp);
    expect(raidAlarm(town)).toBe(false);
    far.position = town.grid.nearestWalkable(add(camp.center, point(0, 5)));
    expect(raidAlarm(town)).toBe(true);
    town.beasts = [];
    // The night's wave is cried from the moment it sets out.
    town.summonRaid();
    expect(raiders(town).length).toBeGreaterThan(0);
    expect(raiders(town).every((m) => distance(m.position, camp.center) > 9)).toBe(true);
    expect(raidAlarm(town)).toBe(true);
    expect(raidAlarm(residentTown().town)).toBe(false);
  });
  it('sends nothing from a purified place and wakes the next one', () => {
    const { town, nearest } = besiegedTown(4);
    town.days = 2;
    town.editHour(9);
    town.tick(0);
    expect(town.opened(nearest)).toBe(true);
    town.depth[nearest] = 3;
    town.beasts = [];
    const seen: number[] = [];
    for (let i = 0; i < 250 * 5; ++i) {
      town.advance(0.2);
      for (const m of raiders(town)) if (!seen.includes(m.lair)) seen.push(m.lair);
    }
    // The pressure ends only with the last place: purifying one wakes the next, and only that one sends.
    expect(seen).toEqual([gateOrder(town)[1]]);
  });
  it('loses the game when the seat falls, while a seat held by residents keeps its last tenth', () => {
    const { town, camp, nearest } = besiegedTown(4);
    town.days = 2;
    camp.health = 0.3;
    raiderAt(town, nearest, add(camp.center, point(0, 1.6)), camp);
    expect(sagaState(town)).toBe(Saga.Playing);
    run(town, 40);
    expect(camp.health).toBe(0);
    expect(sagaState(town)).toBe(Saga.Defeat);
    // Nobody raises a fallen seat again.
    town.beasts = [];
    run(town, 30);
    expect(camp.health).toBe(0);

    const old = residentTown();
    old.camp.health = 0.3;
    raiderAt(old.town, old.nearest, add(old.camp.center, point(0, 1.6)), old.camp);
    run(old.town, 40);
    expect(old.camp.health).toBeCloseTo(0.1, 5);
    expect(sagaState(old.town)).toBe(Saga.Playing);
  });
  it('pours well over a hundred creatures out of a place before its guardian comes', () => {
    const { town, nearest } = besiegedTown(),
      mouth = town.grid.nearestWalkable(monsterEntrance(town.map().dungeons()[nearest]));
    town.map().dungeons()[nearest].discovered = true;
    const striker = child(town, add(mouth, point(0, 1)));
    town.blowStrength = () => 400;
    expect(town.orderAttackDungeon([striker.id], nearest)).toBe(true);
    for (let i = 0; i < 200 && dungeonStatus(town, nearest).phase !== 'defending'; ++i) {
      striker.health = 1;
      town.advance(0.2);
    }
    expect(dungeonStatus(town, nearest).phase).toBe('defending');
    const poured = town.monsters().filter((m) => m.lair === nearest && !m.raider);
    expect(poured.length).toBeGreaterThan(90);
    expect(poured.filter((m) => m.rank === MonsterRank.Guardian)).toHaveLength(1);
    expect(poured.filter((m) => m.rank === MonsterRank.Brute).length).toBeGreaterThanOrEqual(8);
  });
});

describe('speed in the besieged game', () => {
  function app() {
    const { town, camp, nearest } = besiegedTown(1);
    const a = { town, speed: 5, paused: false, ...rendering };
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the speed functions read only town, speed and paused.
    return { a: a as unknown as typeof a & typeof rendering, town, camp, nearest };
  }
  it('keeps the chosen speed for a skirmish far away and holds it for a fight near Odin or at the seat', () => {
    const { a, town, camp, nearest } = app(),
      far = town.grid.nearestWalkable(add(camp.center, point(40, 0))),
      scout = town.folk.find((p) => p.race === Race.TreeBorn)!,
      foe = new Monster(town.nextMonster++, nearest, { ...far });
    foe.health = 1000;
    town.beasts.push(foe);
    scout.position = { ...far };
    town.strike(scout, foe);
    expect(town.inCombat()).toBe(true);
    expect(a.gameSpeed()).toBe(5);
    // The same blow beside Odin.
    odinOf(town)!.position = town.grid.nearestWalkable(add(far, point(3, 0)));
    town.tick(0);
    expect(a.gameSpeed()).toBe(2);
    // The fight over, the clock takes up the chosen speed by itself.
    town.beasts = [];
    town.time += 4;
    town.tick(0);
    expect(a.gameSpeed()).toBe(5);
  });
});
