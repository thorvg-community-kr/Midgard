// The campaign in three steps, an experiment behind `steps` (`campaign-steps.ts`): thirty days, the frost family from
// day 11 and the fire family from day 21, and Surtr's fall on day 30 wins the run.
import { afterEach, describe, expect, it } from 'vitest';
import { isBoss } from '../../packages/engine/src/boss-raids';
import { Family, FoeBody, foeLook, shootsArrows } from '../../packages/engine/src/campaign-steps';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { experiment, experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { beyond } from '../../packages/engine/src/gate-progression';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { roundOutlook, stepRounds } from '../../packages/engine/src/raid-rounds';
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
/** A town on the dawn of `day`: the day before it is kept as reached, and its night is let run out. */
function dawnOf(day: number): Town {
  const town = newOdinTown(5);
  town.told.push(`round:${day - 1}`);
  stepRounds(town, beyond);
  town.time += 60;
  stepRounds(town, beyond);
  expect(roundOutlook(town)).toMatchObject({ round: day, phase: 'round' });
  return town;
}

describe('the campaign in steps', () => {
  it('brings the rounds and the bosses with it', () => {
    only({ steps: true });
    expect([experiment('rounds'), experiment('bosses')]).toEqual([true, true]);
  });
  it("makes day 12's horde of the frost: wolves, skeleton soldiers and frost giants, no creepers or flitters", () => {
    only({ steps: true });
    const town = dawnOf(12);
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
    const town = dawnOf(15), odin = odinOf(town)!;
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
  it("wins the run when Surtr falls on day 30, and no day comes after", () => {
    only({ steps: true });
    const town = dawnOf(30);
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
    expect(roundOutlook(town)?.round).toBe(30);
  });
  it('changes nothing with the switch off: day 30 is still Ymir\'s thought and its fallen boss wins nothing', () => {
    only({ rounds: true, bosses: true });
    const town = dawnOf(30);
    for (const m of raiders(town)) expect(foeLook(town, m).family).toBe(Family.Thought);
    town.beasts.find(isBoss)!.health = 0;
    town.advance(0.1);
    expect(sagaState(town)).toBe(Saga.Playing);
  });
});
