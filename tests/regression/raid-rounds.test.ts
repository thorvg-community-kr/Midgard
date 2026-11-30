// The experiment `rounds`: the horde comes by day, a round that is over only when every one of its enemies is felled,
// then a night counts down to the next dawn; a worker takes up no foe unless the player has placed it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayCycle } from '../../packages/engine/src/day-cycle';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point } from '../../packages/engine/src/geometry';
import { guards, placeUnit, shunsFights } from '../../packages/engine/src/night-roles';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { resetInvasionDials } from '../../packages/engine/src/raid-progression';
import { roundOutlook, stepRounds } from '../../packages/engine/src/raid-rounds';
import { canGiveLife, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { gainExperience } from '../../packages/engine/src/level-up';
import { mergeByHand } from '../../packages/engine/src/sprout-merge';
import { isBoss } from '../../packages/engine/src/boss-raids';
import type { Town } from '../../packages/engine/src/town';

const allOff = () => setExperiments(Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])));
beforeEach(() => setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true }));
afterEach(() => {
  allOff();
  resetInvasionDials();
});
const raiders = (town: Town) => town.beasts.filter((m) => m.raider && m.health > 0);
const daylight = (town: Town) => {
  const { sunrise, sunset } = dayCycle(town.yearFraction(), 0.5), hour = town.dayFraction();
  return hour > sunrise && hour < sunset;
};

describe('rounds by day, rest by night', () => {
  it('ends a day only when its last enemy is felled, then counts the night down to dawn', () => {
    const town = newOdinTown(5);
    stepRounds(town, beyond);
    expect(roundOutlook(town)).toMatchObject({ round: 0, phase: 'breather', wait: 45 });
    town.time += 45;
    stepRounds(town, beyond);
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'round' });
    expect(town.told).toContain('round:1');
    const sent = raiders(town);
    expect(sent.length).toBe(6);
    for (const m of sent.slice(1)) m.health = 0;
    town.time += 1;
    stepRounds(town, beyond);
    expect(roundOutlook(town)?.phase).toBe('round');
    sent[0].health = 0;
    town.time += 1;
    stepRounds(town, beyond);
    // The night is the longer the sooner the day was held: two seconds into a day of 110.
    expect(roundOutlook(town)).toMatchObject({ round: 1, phase: 'breather', wait: 52 });
  });
  it('shows the day while a round is open and the last of the night as it ends', () => {
    const town = newOdinTown(5);
    stepRounds(town, beyond);
    expect(daylight(town)).toBe(false);
    town.time += 45;
    stepRounds(town, beyond);
    for (let i = 0; i < 40; ++i) {
      town.time += 1;
      town.dayFraction();
    }
    expect(daylight(town)).toBe(true);
    // Held early in its day, dusk falls within a few seconds of the night.
    for (const m of raiders(town)) m.health = 0;
    stepRounds(town, beyond);
    for (let i = 0; i < 6; ++i) {
      town.time += 1;
      town.dayFraction();
    }
    expect(daylight(town)).toBe(false);
  });
  it('keeps a worker out of fights unless it is placed, and a placed one guards its place by day', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const worker = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y)), 'worker');
    stepRounds(town, beyond);
    expect(shunsFights(town, worker)).toBe(true);
    expect(placeUnit(town, worker.id, point(odin.position.x + 3, odin.position.y + 1))).toBe(true);
    expect(shunsFights(town, worker)).toBe(false);
    expect(guards(town, worker)).toBe(false);
    town.time += 45;
    stepRounds(town, beyond);
    expect(guards(town, worker)).toBe(true);
  });
  it('banks what Odin learns in the battle and pays it once the day is held', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    stepRounds(town, beyond);
    town.time += 45;
    stepRounds(town, beyond);
    const level = odin.level, experience = odin.experience;
    gainExperience(town, odin, 30);
    expect([odin.level, odin.experience]).toEqual([level, experience]);
    for (const m of raiders(town)) m.health = 0;
    town.time += 1;
    stepRounds(town, beyond);
    expect(odin.experience).toBe(experience);
    town.time += 2;
    stepRounds(town, beyond);
    expect(odin.level * 1000 + odin.experience).toBeGreaterThan(level * 1000 + experience);
  });
  it('gives life only in the available time, free of mana', () => {
    const town = newOdinTown(5);
    const cell = Array.from({ length: town.world.width() * town.world.width() }, (_, i) => i).find((i) => canGiveLife(town, i))!;
    expect(cell).toBeGreaterThanOrEqual(0);
    stepRounds(town, beyond);
    town.time += 45;
    stepRounds(town, beyond);
    expect(canGiveLife(town, cell)).toBe(false);
  });
  it('merges by hand only four of a kind and tier', () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, merge: true });
    const town = newOdinTown(5), odin = odinOf(town)!;
    const at = (i: number) => town.grid.nearestWalkable(point(odin.position.x + 2 + i * 0.4, odin.position.y));
    const three = [0, 1, 2].map((i) => makeSprout(town, TreeSpecies.GreenFir, at(i), 'worker'));
    expect(mergeByHand(town, three[0].id, three[1].id)).toBe('needs four');
    makeSprout(town, TreeSpecies.GreenFir, at(3), 'worker');
    expect(mergeByHand(town, three[0].id, three[1].id)).toBe('merged');
    expect(town.folk.filter((p) => p.health > 0 && p.id !== odin.id).length).toBe(1);
  });
  it('sends the boss on the fifth day with the bosses on, and holds the day only once it is felled', () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true, bosses: true });
    const town = newOdinTown(5);
    town.told.push('round:4');
    stepRounds(town, beyond);
    town.time += 25;
    stepRounds(town, beyond);
    expect(roundOutlook(town)).toMatchObject({ round: 5, phase: 'round' });
    const boss = town.beasts.find(isBoss)!;
    expect(boss).toBeDefined();
    for (let i = 0; i < 200 && roundOutlook(town)!.left > 1; ++i) {
      for (const m of raiders(town)) if (m !== boss) m.health = 0;
      town.time += 2;
      stepRounds(town, beyond);
    }
    expect(roundOutlook(town)?.phase).toBe('round');
    boss.health = 0;
    town.time += 1;
    stepRounds(town, beyond);
    expect(roundOutlook(town)?.phase).toBe('breather');
  });
});
