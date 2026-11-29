import { afterEach, describe, expect, it } from 'vitest';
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
import { CombatCue, MonsterRank } from '../../packages/engine/src/combat-events';
import { rankMonster } from '../../packages/engine/src/monster-ranks';
import { monsterEntrance } from '../../packages/engine/src/town-monsters';
import { groupGap, groupRanks, groupSize, resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { sendGroupNow } from '../../packages/engine/src/town-encounters';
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
  const town = new Town(5, 176),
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
  it('grows from one creature at a time to twos and threes, then brutes, and mixes spitters with melee', () => {
    // The ramp alone, by the minutes of the game: a quiet daytime stream against one open place and a small settlement.
    expect([...Array(19).keys()].map((minute) => groupSize(minute, 0, 1, false, 0))).toEqual([1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3]);
    expect(groupRanks(1)).toEqual([MonsterRank.Grunt]);
    expect(groupRanks(3)).toEqual([MonsterRank.Grunt, MonsterRank.Grunt, MonsterRank.Grunt]);
    expect(groupRanks(4)).toEqual([MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Swarmer, MonsterRank.Swarmer]);
    expect(groupRanks(6)).toEqual([
      MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Swarmer, MonsterRank.Swarmer, MonsterRank.Spitter, MonsterRank.Spitter,
    ]);
    // The night brings more.
    expect([groupSize(21, 0, 1, false, 0), groupSize(21, 0, 1, true, 0)]).toEqual([4, 5]);
  });
  it('begins with the first tree child, before any camp, and is never quiet for long; it says nothing of it', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      nearest = gateOrder(town)[0];
    town.notices.length = 0;
    run(town, 60);
    // Odin alone: nothing has woken.
    expect(town.opened(nearest)).toBe(false);
    child(town, add(odin.position, point(1, 0)));
    run(town, 20);
    // The place keeps still for a short grace after it wakes, then the first sets out.
    expect(town.opened(nearest)).toBe(true);
    expect(raiders(town).length).toBeGreaterThanOrEqual(1);
    // Every group struck down at once: the next one sets out a few seconds later, not a gap later.
    let groups = 0;
    for (let i = 0; i < 500; ++i) {
      const out = raiders(town);
      groups += out.length ? 1 : 0;
      for (const m of out) m.health = 0;
      town.advance(0.2);
    }
    expect(groups).toBeGreaterThanOrEqual(10);
    // Nothing announces an invasion.
    expect(town.notices.filter((text) => /raid|wave|pack|tonight|gather|sets out|beaten/i.test(text))).toEqual([]);
  });
  it('lets a spitter fight from range and keep its distance', () => {
    const { town, camp, nearest } = besiegedTown(),
      target = child(town, add(camp.center, point(3, 3))),
      spitter = raiderAt(town, nearest, add(target.position, point(3.5, 0)), camp);
    rankMonster(spitter, MonsterRank.Spitter);
    spitter.strength = 0.01;
    let shots = 0,
      nearest_ = Infinity;
    for (let i = 0; i < 100; ++i) {
      target.health = 1;
      town.advance(0.1);
      shots += town.hits().filter((h) => h.onPerson && h.person === target.id && h.ranged && h.at === town.time).length;
      nearest_ = Math.min(nearest_, distance(spitter.position, target.position));
    }
    expect(shots).toBeGreaterThan(2);
    expect(nearest_).toBeGreaterThan(2);
  });
  it('sends nothing from a purified place and wakes the next one', () => {
    const { town, nearest } = besiegedTown(4);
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
    // The invasion ends only with the last place: purifying one wakes the next, and only that one sends.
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

describe("the invasion's settings", () => {
  afterEach(resetInvasionDials);
  it('set the gap, the size, the ramp, the growth and pace per hour and the mix, and reset to the defaults', () => {
    const read = () => [
      groupGap(0, 1, 0, false, 0.5),
      groupGap(0, 1, 0, false, 0.5, 120),
      groupSize(0, 0, 1, false, 0),
      groupSize(7, 0, 1, false, 0),
      groupSize(120, 0, 1, false, 0),
      groupRanks(6),
    ];
    const defaults = [10, 10, 1, 2, 11, [MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Swarmer, MonsterRank.Swarmer, MonsterRank.Spitter, MonsterRank.Spitter]];
    expect(read()).toEqual(defaults);
    setInvasionDials({ gap: 5, size: 2, ramp: 1, growth: 1, pace: 1, brutes: false, ranged: false });
    expect(read()).toEqual([5, 1.25, 2, 9, 40, Array(6).fill(MonsterRank.Swarmer)]);
    resetInvasionDials();
    expect(read()).toEqual(defaults);
  });
  it('stop the stream when it is off, while a group can still be sent by hand', () => {
    setInvasionDials({ stream: false });
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    child(town, add(odin.position, point(1, 0)));
    run(town, 60);
    expect(raiders(town)).toEqual([]);
    expect(sendGroupNow(town)).toBe(1);
    expect(raiders(town).length).toBe(1);
  });
});

describe('speed in the besieged game', () => {
  function app() {
    const { town, camp, nearest } = besiegedTown(1);
    const a = { town, speed: 5, paused: false, ...rendering };
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the speed functions read only town, speed and paused.
    return { a: a as unknown as typeof a & typeof rendering, town, camp, nearest };
  }
  // The user, 2026-11-29: "Remove the feature that goes to double speed during combat; just make it unlimited."
  it('keeps the chosen speed through a fight, far away or beside Odin', () => {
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
    expect(town.inCombat()).toBe(true);
    expect(a.gameSpeed()).toBe(5);
  });
});

describe('a raid beaten off', () => {
  it('is counted once every raider at the seat is down, for the Arms quest', () => {
    setInvasionDials({ stream: false });
    const { town, camp, nearest } = besiegedTown();
    const beast = raiderAt(town, nearest, add(camp.center, point(2, 0)), camp);
    town.advance(0.2);
    expect(town.raiding()).toBe(true);
    expect(town.chronicle.raidsRepelled).toBe(0);
    // Odin, beside it, strikes it down in the fight; it bites no more meanwhile, or his thrust would not land.
    beast.health = 1;
    beast.ready = town.time + 1000;
    const odin = odinOf(town)!;
    odin.position = town.grid.nearestWalkable(add(beast.position, point(0.6, 0)));
    for (let i = 0; i < 100 && beast.health > 0; ++i) town.advance(0.2);
    expect(beast.health).toBeLessThanOrEqual(0);
    town.advance(0.2);
    expect(town.chronicle.raidsRepelled).toBe(1);
  });
});
