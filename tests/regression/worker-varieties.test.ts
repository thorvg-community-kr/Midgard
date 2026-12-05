import { describe, expect, it } from 'vitest';
import { Structure } from '../../packages/engine/src/building-catalog';
import { point } from '../../packages/engine/src/geometry';
import { workerVarietyOf } from '../../packages/engine/src/kind-varieties';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Activity } from '../../packages/engine/src/person';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';

// The user, 2026-12-04: workers split into woodcutters and miners so wood and stone are gathered evenly, then "wood 60,
// stone 40" (70/30 since 2026-12-06, a fighter costing wood alone); building is common to both.
describe('woodcutters and miners', () => {
  it('are born seven woodcutters to three miners, each gathers only its own, and both build', () => {
    const town = newOdinTown(5);
    town.peace = true;
    const at = odinOf(town)!.position,
      workers = Array.from({ length: 10 }, (_, i) =>
        makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(at.x + (i % 4) - 2, at.y + Math.floor(i / 4) + 1)), 'worker'));
    expect(workers.filter((p) => workerVarietyOf(p) === 'miner')).toHaveLength(3);
    const own = new Map<number, Set<Activity>>(workers.map((p) => [p.id, new Set()]));
    for (let i = 0; i < 1200; ++i) {
      town.advance(0.1);
      for (const p of workers) if (p.task === Activity.Felling || p.task === Activity.Mining) own.get(p.id)!.add(p.activity);
    }
    for (const p of workers) {
      const did = own.get(p.id)!;
      // A miner finding every rock near taken may fell rather than stand about; a woodcutter, with trees aplenty, never mines.
      if (workerVarietyOf(p) === 'woodcutter') expect(did.has(Activity.Mining)).toBe(false);
      expect(did.has(workerVarietyOf(p) === 'miner' ? Activity.Mining : Activity.Felling)).toBe(true);
    }
    const spot = [...Array(64).keys()].map((i) => point(Math.round(at.x) + (i % 8) - 4 + 0.5, Math.round(at.y) + Math.floor(i / 8) - 4 + 0.5))
      .find((q) => town.canPlace(Structure.Tent, q, 0).ok)!;
    expect(town.place(Structure.Tent, spot, 0)).toBe(true);
    const tent = town.placed.at(-1)!;
    const built = new Set<string>();
    for (let i = 0; i < 1200 && !tent.built(); ++i) {
      town.advance(0.1);
      for (const p of workers) if (p.task === Activity.Building && p.taskSite === tent.id) built.add(workerVarietyOf(p)!);
    }
    expect([...built].sort()).toEqual(['miner', 'woodcutter']);
  });
});
