import { newOdinTown } from '../../packages/engine/src/odin-player';
import { afterEach, describe, expect, it } from 'vitest';
import { dungeonThreat, flowRate, hardness, hardnessNow, resetInvasionDials, setInvasionDials, threatWeeks } from '../../packages/engine/src/raid-progression';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { applyMonsterBalance, hardenRaider, raidRewardHealth } from '../../packages/engine/src/monster-ranks';
import { Monster } from '../../packages/engine/src/person';
import { Building } from '../../packages/engine/src/town-models';
import { Structure } from '../../packages/engine/src/building-catalog';
import { point } from '../../packages/engine/src/geometry';
import { Town } from '../../packages/engine/src/town';
import { DungeonKind } from '../../packages/engine/src/world-types';

describe('weekly dungeon pressure', () => {
  it('holds pressure within the week and raises numbers and strength at the next week', () => {
    const camp = new Building(0, Structure.Camp, point(3, 3), 0, 0);
    const opening = dungeonThreat(0, point(), [camp]);
    expect(dungeonThreat(6, point(), [camp])).toEqual(opening);
    const next = dungeonThreat(7, point(), [camp]);
    expect(next.count).toBeGreaterThan(opening.count);
    expect(next.health).toBeGreaterThan(opening.health);
    expect(next.damage).toBeGreaterThan(opening.damage);
    expect(dungeonThreat(13, point(), [camp])).toEqual(next);
  });
  it('uses the nearby completed camp rather than a far castle or unfinished keep', () => {
    const camp = new Building(0, Structure.Camp, point(2, 2), 0, 0);
    const castle = new Building(1, Structure.Castle, point(100, 100), 0, 0);
    const keep = new Building(2, Structure.Keep, point(1, 1), 0, 0);
    keep.progress = 0.8;
    expect(dungeonThreat(14, point(), [castle, camp, keep]).tier).toBe(0);
    expect(dungeonThreat(14, point(), [castle]).tier).toBe(0);
    keep.progress = 1;
    expect(dungeonThreat(14, point(), [castle, camp, keep]).tier).toBe(2);
    // Fortifying the seat must never make the raids themselves worse.
    expect({ ...dungeonThreat(14, point(), [keep]), tier: 0 }).toEqual(dungeonThreat(14, point(), [camp]));
  });
  it('bounds both swarm size and strength', () => {
    const castle = new Building(0, Structure.Castle, point(), 0, 0),
      cap = dungeonThreat(threatWeeks * 7, point(), [castle]);
    expect(dungeonThreat(700, point(), [castle]).count).toBe(12);
    expect(dungeonThreat(700, point(), [castle])).toEqual({ ...cap, week: 100 });
    expect(cap.health).toBeGreaterThan(dungeonThreat(threatWeeks * 7 - 1, point(), [castle]).health);
  });
  it('keeps the weekly strength increase out of the notice feed', () => {
    const town = new Town(5, 32),
      camp = new Building(0, Structure.Camp, town.map().camp(), 0, 0);
    camp.village = 0;
    town.placed.push(camp);
    town.foundSettlement(0);
    town.days = 6;
    town.notices = [];
    town.newDay();
    expect(town.notices.some((text) => text.startsWith('Week 1:'))).toBe(false);
  });
  it('never lets the seat shoot, however fortified: only a tower does', () => {
    const town = new Town(5, 32),
      seat = new Building(0, Structure.Keep, town.map().camp(), 0, 0);
    seat.village = 0;
    town.placed.push(seat);
    town.foundSettlement(0);
    const lair = town.map().dungeons().findIndex((d) => d.kind !== DungeonKind.GiantHall),
      beast = new Monster(town.nextMonster++, lair, { x: seat.center.x + 3, y: seat.center.y });
    beast.raider = true;
    beast.health = 5;
    town.beasts.push(beast);
    for (let t = 0; t < 3; t += 0.1) {
      town.time += 0.1;
      town.defendSettlement(0.1);
    }
    expect(beast.health).toBe(5);
    expect(town.hits()).toHaveLength(0);
  });
  it('recognises a wounded raider from before levels were saved by its full health', () => {
    const raider = new Monster(1, 0, point());
    raider.raider = true;
    raider.vigor = 8;
    raider.health = 0.8;
    applyMonsterBalance(raider);
    expect(raider.vigor).toBeCloseTo(10.4);
    expect(raider.health).toBeCloseTo(1.04);
    hardenRaider(raider);
    expect(raider.health / raider.vigor).toBeCloseTo(0.1);
    expect(raidRewardHealth(raider)).toBeCloseTo(8);
  });
});

describe('the hardening', () => {
  afterEach(() => {
    resetInvasionDials();
    setExperiments(Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])));
  });
  it('raises a raider by its share each minute from the minute it begins, the rounds by their own share a day', () => {
    setInvasionDials({ harden: 0.2, roundHarden: 0.1, hardenFrom: 5 });
    setExperiments({ rounds: false });
    expect([hardness(4), +hardness(7).toFixed(4)]).toEqual([1, 1.44]);
    // With the rounds the days harden, from day 5, whatever the clock, times the day's own press (`hardnessNow`).
    setExperiments({ rounds: true });
    const town = newOdinTown(5);
    town.told.push('round:9');
    town.time += 3600;
    expect(+hardnessNow(town).toFixed(4)).toBe(2.1229);
  });
  it('grows the flow with the might of the settlement only while that dial is on', () => {
    // At minute 0, by day, outside winter: 110 raiders a minute, and a quarter more for each point of might past 20.
    expect(flowRate(0, 420, false, 0)).toBe(110);
    setInvasionDials({ might: true });
    expect(flowRate(0, 420, false, 0)).toBe(210);
  });
});
