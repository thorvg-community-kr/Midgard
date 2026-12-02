// A tree child standing in a filling danger mark (a boss's slam, Surtr's line) steps out of it before it strikes
// (`danger-marks.ts`): the user's known flaw, "tree children cannot step out of a mark".
import { describe, expect, it } from 'vitest';
import { CombatCue } from '../../packages/engine/src/combat-events';
import { liveMarks, stepOutOfMark } from '../../packages/engine/src/danger-marks';
import { distance, point } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';

describe('danger marks', () => {
  it('sends a tree child under a filling mark out past its rim, and lets it be once the mark has struck', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      at = town.grid.nearestWalkable(point(odin.position.x + 3, odin.position.y)),
      child = makeSprout(town, TreeSpecies.GreenFir, at, 'warrior');
    town.emit(CombatCue.Telegraph, child.position, { creature: -1, radius: 2.4, duration: 1.6 });
    expect(liveMarks(town, town.time).length).toBe(1);
    // It sees the mark only after a moment's reaction.
    expect(stepOutOfMark(town, child)).toBe(false);
    town.time += 0.6;
    expect(stepOutOfMark(town, child)).toBe(true);
    // It walks to a spot past the rim (2.4 tiles and 0.45 more).
    expect(distance(child.path.at(-1)!, at)).toBeGreaterThan(2.4);
    town.time += 1.1;
    expect([liveMarks(town, town.time).length, stepOutOfMark(town, child)]).toEqual([0, false]);
  });
});
