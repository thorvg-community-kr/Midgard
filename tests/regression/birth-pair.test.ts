// Random births with two candidates (`birthPair` in `sprouts.ts`): the user, 2026-12-01, "Let's have 2 candidates come
// out at random."
import { afterEach, describe, expect, it } from 'vitest';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { birthPair, bornType, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { toggleType } from '../../packages/engine/src/unit-types';
import type { Town } from '../../packages/engine/src/town';

const only = (on: Record<string, boolean>) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
afterEach(() => only({}));
/** A town with every kind opened and `workers` workers among `fighters` warriors. */
function opened(workers: number, fighters: number): Town {
  const town = newOdinTown(5), odin = odinOf(town)!;
  for (const id of ['type:warrior', 'type:archer', 'type:mage', 'type:breaker']) town.told.push('perk:' + id);
  for (let i = 0; i < workers + fighters; ++i)
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 2 + (i % 5) * 0.5, odin.position.y + Math.floor(i / 5) * 0.5)), i < workers ? 'worker' : 'warrior');
  return town;
}

describe('two candidates', () => {
  it('draws two different kinds a day, and one of them is the worker while workers are under a third', () => {
    only({ randomBirth: true, rounds: true });
    const few = birthPair(opened(1, 9));
    expect(few.length).toBe(2);
    expect(few[0]).not.toBe(few[1]);
    expect(few).toContain('worker');
    const many = birthPair(opened(9, 3));
    expect(many[0]).not.toBe(many[1]);
  });
  it('gives the chosen of the two', () => {
    only({ randomBirth: true, rounds: true });
    const town = opened(1, 9), pair = birthPair(town);
    toggleType(town, pair[1]);
    expect(bornType(town)).toBe(pair[1]);
    toggleType(town, pair[0]);
    expect(bornType(town)).toBe(pair[0]);
  });
});
