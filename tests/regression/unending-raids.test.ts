import { afterEach, describe, expect, it } from 'vitest';
import * as rendering from '../../apps/web/src/native/game-render';
import { Town } from '../../packages/engine/src/town';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Building } from '../../packages/engine/src/town-models';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Calling, Monster, Race, Role } from '../../packages/engine/src/person';
import { gateOrder, kindOfSpell, streamMuster, wayLair } from '../../packages/engine/src/gate-progression';
import { lairBreed } from '../../packages/engine/src/town-monsters';
import { thoughtName } from '../../packages/engine/src/thought-names';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { inPlay, inWidestView, playArea } from '../../packages/engine/src/play-area';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { add, distance, point, project, type Point } from '../../packages/engine/src/geometry';
import { CombatCue, MonsterRank } from '../../packages/engine/src/combat-events';
import { rankMonster } from '../../packages/engine/src/monster-ranks';
import { flowRank, flowRate, flowSwell, groupGap, groupRanks, groupSize, resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { sendGroupNow } from '../../packages/engine/src/town-encounters';
import { odinOf } from '../../packages/engine/src/odin-identity';

/** Odin's new game with a finished camp and, when asked, tree children standing by it. */
function besiegedTown(children = 0) {
  const town = newOdinTown(5),
    camp = new Building(town.nextId++, Structure.Tent, town.grid.nearestWalkable(add(town.map().camp(), point(3, 0))), 0, 0);
  town.placed.push(camp);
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
  it('pours a flow that thickens with the minutes, swells and lulls, and brings brutes and spitters in as it goes', () => {
    // The flow out of one place, raiders a minute, by the minutes of the game: a quiet daytime stream, no might.
    expect([0, 10, 20].map((minute) => flowRate(minute, 0, false, 0))).toEqual([110, 410, 710]);
    // The night thickens it, and so does the settlement's might.
    expect(flowRate(10, 0, true, 0)).toBeCloseTo(533, 5);
    expect(flowRate(10, 60, false, 0)).toBe(420);
    // Every three seconds a few set out; what is left over of the flow is taken by lot.
    expect(groupGap(0, 0.5)).toBe(3);
    expect([groupSize(50, 3, 0.4), groupSize(50, 3, 0.6), groupSize(1000, 3, 0)]).toEqual([3, 2, 40]);
    // At first a tenth are plain and the rest the swarm; by minute twenty brutes and spitters are among them.
    expect([0.05, 0.15].map((roll) => flowRank(0, roll))).toEqual([MonsterRank.Grunt, MonsterRank.Swarmer]);
    expect([0.1, 0.2, 0.35, 0.6].map((roll) => flowRank(20, roll))).toEqual([MonsterRank.Brute, MonsterRank.Spitter, MonsterRank.Grunt, MonsterRank.Swarmer]);
    expect(groupRanks(4, 20, (i) => [0.6, 0.2, 0.1, 0.35][i])).toEqual([MonsterRank.Brute, MonsterRank.Grunt, MonsterRank.Swarmer, MonsterRank.Spitter]);
    // Past the cap the horde grows in bulk: brutes keep taking the swarm's share, a third of the flow by the hour.
    expect([0.3, 0.4, 0.55, 0.65].map((roll) => flowRank(60, roll))).toEqual([MonsterRank.Brute, MonsterRank.Spitter, MonsterRank.Grunt, MonsterRank.Swarmer]);
    expect([0.34, 0.36].map((roll) => flowRank(120, roll))).toEqual([MonsterRank.Brute, MonsterRank.Spitter]);
    // The flow swells and lulls by the world's seed, smoothly, never pouring evenly.
    const swells = [...Array(2000).keys()].map((hundredth) => flowSwell(5, 0, hundredth / 100));
    expect(Math.min(...swells)).toBeLessThan(0.75);
    expect(Math.max(...swells)).toBeGreaterThan(1.25);
    expect(swells.every((v, i) => v >= 0.5 && v <= 1.5 && (i === 0 || Math.abs(v - swells[i - 1]) < 0.05))).toBe(true);
    expect(swells).toEqual([...Array(2000).keys()].map((hundredth) => flowSwell(5, 0, hundredth / 100)));
  });
  // The user, 2026-12-01: "on the left side, trees; on the right side, the one place the enemies swarm in from. Limit
  // the place the enemies come from to one place."
  it('comes out of the land beyond out of sight, every group by the one way in on the screen\'s right, and walks in by it', () => {
    const { town } = besiegedTown(4),
      area = playArea(town.world),
      odin = odinOf(town)!;
    town.editHour(9);
    // Seed 5: the east strand, the south pass and the south-west strand. The east strand lies farthest right on the
    // screen, and it is the one. Each mouth lies out of the widest views from the play area (`playAreaRules.sight`).
    expect(area.entries.map((entry) => [entry.gate, entry.width, entry.mouth])).toEqual([
      [point(117.5, 58.5), 8, point(137.5, 78.5)],
      [point(102.5, 69.5), 7, point(104.5, 92.5)],
      [point(86.5, 71.5), 3, point(80.5, 79.5)],
    ]);
    expect(area.way).toBe(0);
    const cameOut = new Map<number, number>(),
      cameIn = new Map<number, number>(),
      outside = new Map<number, { x: number; y: number }>(),
      onLeg = (from: Point, to: Point, at: Point): number => {
        const dx = to.x - from.x, dy = to.y - from.y,
          t = Math.max(0, Math.min(1, ((at.x - from.x) * dx + (at.y - from.y) * dy) / (dx * dx + dy * dy || 1)));
        return distance(at, point(from.x + dx * t, from.y + dy * t));
      },
      // The walk from each way's mouth to its gate over the open land: where its groups come out along.
      walks = area.entries.map((entry) => {
        town.afield = true;
        const path = town.grid.path(entry.mouth, entry.gate, true);
        town.afield = false;
        return [entry.mouth, ...path];
      }),
      onWay = (k: number, at: Point): number => Math.min(...walks[k].slice(1).map((to, i) => onLeg(walks[k][i], to, at)));
    for (let i = 0; i < 5 * 120; ++i) {
      town.advance(0.2);
      for (const m of raiders(town)) {
        if (!cameOut.has(m.id)) {
          // Where a raider came out: on the way in, between its mouth and its gate, in the land beyond, climbing out,
          // and out of every widest view round where Odin stands (`nearerMouth`).
          cameOut.set(m.id, area.entries.findIndex((_, k) => onWay(k, m.home) < 3));
          expect(inPlay(town.world, m.home)).toBe(false);
          expect(inWidestView(project(odin.position.x, odin.position.y), project(m.home.x, m.home.y))).toBe(false);
          expect(m.bornAt).toBeGreaterThan(0);
        }
        if (!inPlay(town.world, m.position)) outside.set(m.id, { ...m.position });
        else if (!cameIn.has(m.id) && outside.has(m.id)) {
          const last = outside.get(m.id)!,
            gaps = area.entries.map((entry) => distance(entry.gate, last));
          cameIn.set(m.id, gaps.indexOf(Math.min(...gaps)));
        }
      }
    }
    expect(cameOut.size).toBeGreaterThan(100);
    expect(new Set(cameOut.values())).toEqual(new Set([0]));
    expect(cameIn.size).toBeGreaterThan(20);
    expect(new Set(cameIn.values())).toEqual(new Set([0]));
    // Every group of twenty minutes would come out there too, whatever the minute.
    const start = town.time;
    for (let group = 0; group < 400; ++group) {
      town.time = start + group * 3;
      expect(onWay(0, streamMuster(town, 0, group).at)).toBeLessThan(1);
    }
    town.time = start;
    // A raider of another kind takes as much a second from whom it bites as a hound does, at its own pace and rhythm.
    const bite = (m: Monster) => (lairBreed(town.world, m).bite * m.strength) / lairBreed(town.world, m).pause;
    const plain = town.monsters().filter((m) => m.raider && m.rank === MonsterRank.Grunt);
    expect(new Set(plain.map((m) => thoughtName(town.world.dungeons(), m))).size).toBe(3);
    expect(new Set(plain.map((m) => bite(m).toFixed(6))).size).toBe(1);
    // A save keeps them as they are, nothing new written.
    const loaded = loadSavedTown(encodeTown(town));
    expect(loaded.monsters().filter((m) => m.raider).map((m) => [m.lair, m.strength])).toEqual(
      town.monsters().filter((m) => m.raider).map((m) => [m.lair, m.strength]),
    );
  });
  it('brings every kind the ways in brought, a kind a minute in turn, never the same twice running', () => {
    // Seed 5's one way brings the hounds of its own place first, then the creepers and the dead of the other two ways.
    const town = newOdinTown(5), start = town.time, area = playArea(town.world),
      kind = () => thoughtName(town.world.dungeons(), new Monster(0, wayLair(town), point(0, 0)));
    expect(area.lairs.map((lair) => thoughtName(town.world.dungeons(), new Monster(0, lair, point(0, 0))))).toEqual(['Rime hound', 'Rime creeper', 'Rime dead']);
    expect([...Array(9).keys()].map((spell) => kindOfSpell(5, spell, 3))).toEqual([2, 1, 0, 2, 0, 1, 0, 1, 2]);
    const minutes = [...Array(6).keys()].map((minute) => {
      town.time = start + minute * 60 + 30;
      return kind();
    });
    expect(minutes).toEqual(['Rime dead', 'Rime creeper', 'Rime hound', 'Rime dead', 'Rime hound', 'Rime creeper']);
    for (const [seed, count] of [[5, 3], [11, 4], [42, 3], [7, 2]]) {
      const kinds = [...Array(60).keys()].map((spell) => kindOfSpell(seed, spell, count));
      expect(kinds.every((k, i) => i === 0 || k !== kinds[i - 1])).toBe(true);
      for (let round = 0; round + count <= 60; round += count) expect(new Set(kinds.slice(round, round + count)).size).toBe(count);
    }
  });
  it('begins with the first tree child, before any camp, and is never quiet for long; it says nothing of it', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    town.notices.length = 0;
    run(town, 60);
    // Odin alone: nothing has come yet.
    expect([town.raidCount, raiders(town).length]).toEqual([0, 0]);
    child(town, add(odin.position, point(1, 0)));
    run(town, 20);
    // The land beyond keeps still for a short grace, then the first set out.
    expect(town.raidCount).toBeGreaterThanOrEqual(1);
    expect(raiders(town).length).toBeGreaterThanOrEqual(1);
    // Every group struck down at once: the next one sets out a few seconds later, not a gap later.
    let groups = 0;
    for (let i = 0; i < 100 && groups < 10; ++i) {
      const out = raiders(town);
      groups += out.length ? 1 : 0;
      for (const m of out) m.health = 0;
      town.advance(0.2);
    }
    expect(groups).toBeGreaterThanOrEqual(10);
    // Nothing announces an invasion.
    expect(town.notices.filter((text) => /raid|wave|pack|tonight|gather|sets out|beaten/i.test(text))).toEqual([]);
  });
  it('begins by itself two minutes in, tree child or none', () => {
    const town = newOdinTown(5);
    run(town, 115);
    expect(town.raidCount).toBe(0);
    run(town, 15);
    expect(town.raidCount).toBeGreaterThanOrEqual(1);
  });
  it('lets a spitter fight from range and keep its distance', () => {
    const { town, camp, nearest } = besiegedTown(),
      target = child(town, add(camp.center, point(3, 3))),
      spitter = raiderAt(town, nearest, add(target.position, point(3.5, 0)), camp);
    rankMonster(spitter, MonsterRank.Spitter);
    spitter.strength = 0.01;
    let shots = 0,
      nearest_ = Infinity;
    // Its mark holds its ground, so what is measured is the spitter's own keeping of its distance.
    const stand = { ...target.position };
    for (let i = 0; i < 100; ++i) {
      target.health = 1;
      target.position = { ...stand };
      town.advance(0.1);
      shots += town.hits().filter((h) => h.onPerson && h.person === target.id && h.ranged && h.at === town.time).length;
      nearest_ = Math.min(nearest_, distance(spitter.position, target.position));
    }
    expect(shots).toBeGreaterThan(2);
    expect(nearest_).toBeGreaterThan(2);
  });
  it('lets a raid destroy the first home and the settlement carry on and rebuild', () => {
    const { town, camp, nearest } = besiegedTown();
    camp.health = 0.01;
    // Odin stands well away: a raider this strong would fell him, and with him the run.
    odinOf(town)!.position = town.grid.nearestWalkable(add(camp.center, point(-9, 0)));
    raiderAt(town, nearest, camp.threshold(), camp);
    for (let i = 0; i < 100 && town.building(camp.id); ++i) town.advance(0.1);
    expect(town.building(camp.id)).toBeNull();
    expect(sagaState(town)).toBe(Saga.Playing);
    expect(town.place(Structure.Tent, camp.center, 0)).toBe(true);
    town.completeConstruction();
    expect(town.placed.map(b => b.kind)).toEqual([Structure.Tent]);
  });
});

describe("the invasion's settings", () => {
  afterEach(resetInvasionDials);
  it('set the gap, the flow, its thickening, the growth and pace per hour and the mix, and reset to the defaults', () => {
    const read = () => [
      groupGap(0, 0.5),
      groupGap(0, 0.5, 120),
      flowRate(0, 0, false, 0),
      flowRate(10, 0, false, 0),
      flowRate(120, 0, false, 0),
      flowRank(20, 0.05),
    ];
    const defaults = [3, 3, 110, 410, 3710, MonsterRank.Brute];
    expect(read()).toEqual(defaults);
    setInvasionDials({ gap: 5, size: 2, thicken: 1, growth: 1, pace: 1, brutes: false, ranged: false });
    const set = read();
    expect(set.slice(0, 3)).toEqual([5, 1.25, 220]);
    // (110 + 10) x2, growing and quickening for a sixth of an hour each: x2^(1/6) twice.
    expect(set[3]).toBeCloseTo(302.38, 2);
    expect(set.slice(4)).toEqual([7360, MonsterRank.Grunt]);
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
    expect(sendGroupNow(town)).toBe(10);
    expect(raiders(town)).toHaveLength(10);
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
