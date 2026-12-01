// The second way to lose with the rounds on (the user, 2026-12-01: "Then let's say it is the end when Odin is left
// alone during the battle. 'The failure of human prosperity'"): the last tree child fallen in a battle, Odin alone.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { beyond } from '../../packages/engine/src/gate-progression';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { callRound, stepRounds } from '../../packages/engine/src/raid-rounds';
import { encodeTown } from '../../packages/engine/src/save-game';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';

const allOff = () => Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false]));
beforeEach(() => setExperiments({ ...allOff(), rounds: true }));
afterEach(() => setExperiments(allOff()));

/** A town at the dawn of day 4 with `children` warriors beside Odin. */
function atDawn(children: number) {
  const town = newOdinTown(5), odin = odinOf(town)!;
  town.told.push('round:3');
  const kids = Array.from({ length: children }, () =>
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y)), 'warrior'));
  stepRounds(town, beyond);
  return { town, kids };
}

describe('Odin alone', () => {
  it('ends the run once the last tree child falls in the battle, and the world stands', () => {
    const { town, kids } = atDawn(1);
    expect(callRound(town)).toBe(true);
    stepRounds(town, beyond);
    expect(sagaState(town)).toBe(Saga.Playing);
    kids[0].health = 0;
    stepRounds(town, beyond);
    expect(sagaState(town)).toBe(Saga.Alone);
    const clock = town.time;
    town.advance(1);
    expect(town.time).toBe(clock);
  });
  it('does not end the run at dawn with no tree child', () => {
    const { town } = atDawn(0);
    stepRounds(town, beyond);
    expect(sagaState(town)).toBe(Saga.Playing);
  });
  it('keeps the end in a save made then', () => {
    const { town, kids } = atDawn(1);
    callRound(town);
    kids[0].health = 0;
    stepRounds(town, beyond);
    expect(sagaState(loadSavedTown(encodeTown(town)))).toBe(Saga.Alone);
  });
});
