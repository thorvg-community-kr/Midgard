import { describe, expect, it } from 'vitest';
import { createFirstPeople, newOdinTown } from '../../packages/engine/src/odin-player';
import { sealFloors, sealable } from '../../packages/engine/src/gate-seals';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { boughGrowth, spraysFor } from '../../packages/engine/src/world-tree-bough';
import type { Town } from '../../packages/engine/src/town';

function purify(town: Town, places: number): void {
  let done = 0;
  town.world.dungeons().forEach((site, index) => {
    if (sealable(site) && done < places) {
      town.depth[index] = sealFloors;
      ++done;
    }
  });
}
describe('the leaves of the World Tree', () => {
  it('is bare at the start, hangs one leaf for the first people and opens a spray a purified place', () => {
    const town = newOdinTown(5);
    expect(boughGrowth(town)).toEqual({ leaf: false, sprays: 0 });
    createFirstPeople(town);
    expect(boughGrowth(town)).toEqual({ leaf: true, sprays: 0 });
    expect(town.notices).toContain('A leaf opens on the World Tree.');
    purify(town, 3);
    expect(boughGrowth(town)).toEqual({ leaf: true, sprays: 3 });
    // Nothing of it is saved: a loaded game tells the same bough from the seals and the deed.
    expect(boughGrowth(loadSavedTown(encodeTown(town)))).toEqual({ leaf: true, sprays: 3 });
    purify(town, 8);
    expect(boughGrowth(town)).toEqual({ leaf: true, sprays: 8 });
  });
  it('spreads another count of places over the eight sprays and keeps the full crown for the last', () => {
    expect([0, 1, 2, 3].map((sealed) => spraysFor(sealed, 3))).toEqual([0, 2, 5, 8]);
    expect([1, 2, 11, 12].map((sealed) => spraysFor(sealed, 12))).toEqual([1, 1, 7, 8]);
    expect(spraysFor(0, 0)).toBe(0);
  });
});
