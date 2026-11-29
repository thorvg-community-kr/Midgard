import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { treePosition } from '../../packages/engine/src/world-map';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { isSprout } from '../../packages/engine/src/sprouts';
import { sealFloors, sealable } from '../../packages/engine/src/gate-seals';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { boughGrowth, spraysFor } from '../../packages/engine/src/world-tree-bough';
import type { Town } from '../../packages/engine/src/town';
import { distance, point } from '../../packages/engine/src/geometry';

/** Odin, left be, gives the first tree life. */
/** Odin, set down beside the nearest tree and left be, gives it life where he stands. */
function firstTreeChild(town: Town): void {
  const odin = odinOf(town)!,
    map = town.world;
  let foot: { x: number; y: number } | null = null;
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < map.width(); x++) {
      const trees = map.at(x, y).trees;
      if (!trees) continue;
      const at = treePosition(map, x, y, trees - 1);
      if (map.revealed(at) && (!foot || distance(at, odin.position) < distance(foot, odin.position))) foot = at;
    }
  odin.position = town.grid.nearestWalkable(point(foot!.x + 0.6, foot!.y + 0.6));
  noteOdinInput(town);
  for (let i = 0; i < 60 * 30 && !town.folk.some(isSprout); ++i) town.advance(1 / 60);
  expect(town.folk.some(isSprout)).toBe(true);
}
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
  it('is bare at the start, hangs one leaf for the first people and opens two sprays a purified place', () => {
    const town = newOdinTown(5);
    expect(boughGrowth(town)).toEqual({ leaf: false, sprays: 0 });
    firstTreeChild(town);
    expect(boughGrowth(town)).toEqual({ leaf: true, sprays: 0 });
    expect(town.notices).toContain('A leaf opens on the World Tree.');
    // Four places: two sprays a place.
    purify(town, 3);
    expect(boughGrowth(town)).toEqual({ leaf: true, sprays: 6 });
    // Nothing of it is saved: a loaded game tells the same bough from the seals and the deed.
    expect(boughGrowth(loadSavedTown(encodeTown(town)))).toEqual({ leaf: true, sprays: 6 });
    purify(town, 4);
    expect(boughGrowth(town)).toEqual({ leaf: true, sprays: 8 });
  });
  it('spreads another count of places over the eight sprays and keeps the full crown for the last', () => {
    expect([0, 1, 2, 3].map((sealed) => spraysFor(sealed, 3))).toEqual([0, 2, 5, 8]);
    expect([1, 2, 11, 12].map((sealed) => spraysFor(sealed, 12))).toEqual([1, 1, 7, 8]);
    expect(spraysFor(0, 0)).toBe(0);
  });
});
