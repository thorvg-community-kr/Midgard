// Ymir's brow (experiment `arena`): the founding shore under a range across the top of the screen, worn through at a
// saddle the horde comes down over out of country no view shows, open to the sea on the right, where the World Tree
// rises in its cove off the coast. Laid again on a load it changes nothing; the title and a game with the switch off
// keep the shore as it was.
import { afterEach, describe, expect, it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { browGapsOf, browInside, browOf, browPoint, browReach, crestAt, setBrow } from '../../packages/engine/src/brow-shape';
import { project } from '../../packages/engine/src/geometry';
import { fractalNoise, noiseLine } from '../../packages/engine/src/world-map';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { inWidestView, playArea } from '../../packages/engine/src/play-area';
import { shapeShore } from '../../packages/engine/src/shore-shaping';
import { worldTreeFoot } from '../../packages/engine/src/world-tree-bough';
import { isWater, unsafeGround } from '../../packages/engine/src/world-types';
import { branchCovers, branchPlan } from '../../packages/native-renderer/src/world-tree';

afterEach(() => setExperiments({ arena: false }));

describe("Ymir's brow", () => {
  it('samples the exact noise field on both sides of lattice and lookup boundaries', () => {
    for (const seed of [5, 0xfffffff9]) for (const y of [3.7, -0.83]) {
      const sample = noiseLine(seed, y);
      for (const x of [-300, -16.00001, -16, -15.99999, -1, -0.001, 0, 12 / Math.fround(2.03), 15.99999, 16, 16.00001, 300])
        expect(sample(x)).toBe(fractalNoise(seed, x, y));
    }
  });
  it('keeps exact shore samples as units share and cross a half-tile cell on different maps', () => {
    const maps = [5, 11].map((seed) => {
      const map = { width: () => 32, height: () => 24 }, brow = browGapsOf({ x: 12, y: 10 }, seed);
      setBrow(map, brow);
      return brow;
    });
    const prepared = maps.map((brow) => [8.5, 18, browReach(brow, 8.5, 18)]);
    for (const [x, y] of [[0, 0], [8.5, 18], [8.51, 18.21], [8.6, 18.49], [8.5, 18],
      [8.75, 18.25], [8.7501, 18.2501], [8.7502, 18.2502], [8.75, 18.25], [-0.5, 1], [32, 24], [33, 25]]) {
      for (const brow of maps) {
        const expected = 1.06 - 0.32 / 9 - 0.02 * browInside(brow, x, y).inside;
        expect(browReach(brow, x, y)).toBe(expected);
        expect(browReach(brow, x, y)).toBe(expected);
      }
    }
    for (const [index, brow] of maps.entries()) {
      const { width, values } = brow.samples!, slot = (36 * width + 17) * 3;
      browReach(brow, 8.77, 18.27);
      expect([...values.subarray(slot, slot + 3)]).toEqual(prepared[index]);
    }
  });
  it('brings the horde over the saddle at the top, out of country no view of the play area shows', () => {
    setExperiments({ arena: true });
    for (const seed of [5, 11]) {
      const town = newOdinTown(seed), map = town.world, area = playArea(map), brow = browOf(map)!, W = area.width;
      const way = area.entries[area.way], saddle = browPoint(brow, brow.saddle, crestAt(brow, brow.saddle));
      // The one way's gate is the highest on the screen and lies at the saddle.
      for (const entry of area.entries) expect(project(entry.gate.x, entry.gate.y).y).toBeGreaterThanOrEqual(project(way.gate.x, way.gate.y).y);
      expect(Math.hypot(way.gate.x - saddle.x, way.gate.y - saddle.y)).toBeLessThan(5);
      // Its mouth is in no widest view from any ground in play.
      const mouth = project(way.mouth.x, way.mouth.y);
      for (let cell = 0; cell < area.inside.length; ++cell)
        if (area.inside[cell]) expect(inWidestView(project((cell % W) + 0.5, Math.floor(cell / W) + 0.5), mouth)).toBe(false);
    }
  });
  it('keeps the World Tree off the ground anyone walks', () => {
    setExperiments({ arena: true });
    for (const seed of [5, 42]) {
      const map = newOdinTown(seed).world, foot = worldTreeFoot(map)!, base = project(foot.x, foot.y), plan = branchPlan(map),
        area = playArea(map), W = area.width;
      for (let cell = 0; cell < area.inside.length; ++cell) {
        const x = cell % W, y = Math.floor(cell / W), terrain = map.tiles[cell].terrain;
        if (!area.inside[cell] || isWater(terrain) || unsafeGround(terrain)) continue;
        expect(branchCovers(base, project(x + 0.5, y + 0.5), 0, plan), `seed ${seed} tile ${x},${y}`).toBe(false);
      }
    }
  });
  it('is laid again on a load without growing back what was felled', () => {
    setExperiments({ arena: true });
    const town = newOdinTown(5), area = playArea(town.world),
      cell = town.world.tiles.findIndex((tile, i) => tile.trees > 0 && area.inside[i]);
    town.world.tiles[cell].trees = 0;
    const land = area.land;
    shapeShore(town);
    expect(town.world.tiles[cell].trees).toBe(0);
    expect(playArea(town.world).land).toBe(land);
  });
  it('leaves a game with the switch off as it was', () => {
    setExperiments({ arena: false });
    const game = newOdinTown(5);
    expect(browOf(game.world)).toBeUndefined();
    expect(playArea(game.world).land).toBe(451);
  });
});
