// The campaign in three steps, an experiment behind `steps` (`campaign-steps.ts`): thirty days, the frost family from
// day 11 and the fire family from day 21, and Surtr's fall on day 30 wins the run.
import { afterEach, describe, expect, it } from 'vitest';
import { bossNumber, isBoss, isEcho } from '../../packages/engine/src/boss-raids';
import { Family, FoeBody, foeLook, shootsArrows } from '../../packages/engine/src/campaign-steps';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { experiment, experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { beyond } from '../../packages/engine/src/gate-progression';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { beginDay, roundOutlook, stepRounds } from '../../packages/engine/src/raid-rounds';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { Monster } from '../../packages/engine/src/person';
import type { Town } from '../../packages/engine/src/town';

const only = (on: Record<string, boolean> = {}) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
afterEach(() => {
  only();
  resetInvasionDials();
});
const raiders = (town: Town) => town.beasts.filter((m) => m.raider && m.health > 0);
/** A few raiders of the stream's make, set out now. */
const makeRaiders = (town: Town) => sendRanks(town, beyond, [MonsterRank.Grunt, MonsterRank.Grunt, MonsterRank.Grunt]);
/** A town in the second half of `day`'s battle: the day before it is kept as reached, the player begins the day at its
 * dawn and its first sixty seconds pour in. */
function dawnOf(day: number): Town {
  const town = newOdinTown(5);
  town.told.push(`round:${day - 1}`);
  // A tree child stands with Odin: alone in the battle, the run would end (`stepAlone`).
  makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position, 'worker');
  stepRounds(town, beyond);
  beginDay(town);
  for (let t = 0; t < 60; t += 2) {
    town.time += 2;
    stepRounds(town, beyond);
  }
  expect(roundOutlook(town)).toMatchObject({ round: day, phase: 'round' });
  return town;
}

describe('the campaign in steps', () => {
  it('brings the rounds and the bosses with it', () => {
    only({ steps: true });
    expect([experiment('rounds'), experiment('bosses')]).toEqual([true, true]);
  });
  it("makes day 7's horde of the frost: wolves, skeleton soldiers and frost giants, no creepers or flitters", () => {
    only({ steps: true });
    const town = dawnOf(7);
    const sent = raiders(town);
    expect(sent.length).toBeGreaterThan(5);
    for (const m of sent) {
      const look = foeLook(town, m);
      expect(look.family).toBe(Family.Frost);
      expect([FoeBody.Wolf, FoeBody.Soldier, FoeBody.Giant]).toContain(look.body);
    }
    // The first step's days stay Ymir's thought.
    expect(foeLook(dawnOf(4), raiders(dawnOf(4))[0]).family).toBe(Family.Thought);
  });
  it("lands a skeleton archer's arrow on a tree child from range", () => {
    only({ steps: true });
    const town = dawnOf(7), odin = odinOf(town)!;
    town.beasts = [];
    setInvasionDials({ stream: false });
    const child = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable({ x: odin.position.x + 3, y: odin.position.y }), 'worker');
    child.health = 50;
    const archer = new Monster(town.nextMonster++, beyond, town.grid.nearestWalkable({ x: child.position.x + 3.2, y: child.position.y }));
    archer.raider = true;
    archer.rank = MonsterRank.Spitter;
    archer.health = archer.vigor = 50;
    archer.strength = 1;
    town.beasts.push(archer);
    expect(shootsArrows(town, archer)).toBe(true);
    for (let i = 0; i < 40; ++i) town.advance(0.1);
    const shot = town.blows.find((h) => h.onPerson && h.person === child.id && h.ranged);
    expect(shot).toBeDefined();
    expect(child.health).toBeLessThan(50);
  });
  it("wins the run when Surtr falls on day 15, and no day comes after", () => {
    only({ steps: true });
    const town = dawnOf(15);
    const surtr = town.beasts.find(isBoss)!;
    expect(foeLook(town, surtr).body).toBe(FoeBody.Surtr);
    expect(sagaState(town)).toBe(Saga.Playing);
    surtr.health = 0;
    town.advance(0.1);
    expect(sagaState(town)).toBe(Saga.Won);
    // The war is over: no group sets out; what is left of the day crumbles in the ending.
    expect(town.peace).toBe(true);
    town.time += 600;
    stepRounds(town, beyond);
    expect(roundOutlook(town)?.round).toBe(15);
  });
  it('changes nothing with the switch off: day 30 is still Ymir\'s thought and its fallen boss wins nothing', () => {
    only({ rounds: true, bosses: true });
    const town = dawnOf(30);
    for (const m of raiders(town)) expect(foeLook(town, m).family).toBe(Family.Thought);
    town.beasts.find(isBoss)!.health = 0;
    town.advance(0.1);
    expect(sagaState(town)).toBe(Saga.Playing);
  });
  it("brings the step's second boss and a weakened echo of its first on day 5, and ends the day when the second falls", () => {
    only({ steps: true });
    const town = dawnOf(5),
      bosses = town.beasts.filter((m) => isBoss(m) && m.health > 0);
    expect(bosses.map((m) => [bossNumber(m), isEcho(m)])).toEqual([[1, false], [0, true]]);
    const run = (seconds: number) => { for (let t = 0; t < seconds; t += 2) { town.time += 2; stepRounds(town, beyond); } };
    run(50);
    for (let i = 0; i < 8; ++i) {
      for (const m of raiders(town)) if (!isBoss(m)) m.health = 0;
      run(2);
    }
    // The echo's fall alone ends nothing; the main boss's fall ends the day and takes the rest with it.
    bosses[1].health = 0;
    run(2);
    expect(roundOutlook(town)?.phase).toBe('round');
    expect(bosses[0].health).toBeGreaterThan(0);
    makeRaiders(town);
    bosses[0].health = 0;
    stepRounds(town, beyond);
    expect(raiders(town).length).toBeGreaterThan(2);
    run(6);
    expect(raiders(town).length).toBe(0);
    expect(roundOutlook(town)?.phase).toBe('night');
  });
});
