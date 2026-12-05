import { afterEach, expect, it } from 'vitest';
import { browOf } from '../../packages/engine/src/brow-shape';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { project } from '../../packages/engine/src/geometry';
import { ShoreLayout } from '../../packages/engine/src/laid-worlds';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { forgetPlayArea, playArea } from '../../packages/engine/src/play-area';
import { RoadNetwork } from '../../packages/engine/src/road-network';
import { captureShore, restoreShore } from '../../packages/engine/src/saved-shore';
import { packWorld, unpackWorld } from '../../packages/engine/src/save-game';
import { shapeShore } from '../../packages/engine/src/shore-shaping';
import { worldTreeFoot } from '../../packages/engine/src/world-tree-bough';
import { isWater, unsafeGround } from '../../packages/engine/src/world-types';
import { branchCovers, branchPlan } from '../../packages/native-renderer/src/world-tree';
import type { WorldMap } from '../../packages/engine/src/world-map';

afterEach(() => setExperiments(experimentDefaults()));
/** The way's gate on the screen from the start: Map 2's lies well to the left and about level. */
const gateFromStart = (map: WorldMap) => {
  const area = playArea(map), gate = area.entries[area.way].gate, camp = map.camp(),
    g = project(gate.x, gate.y), c = project(camp.x, camp.y);
  return { x: g.x - c.x, y: g.y - c.y };
};

it('a Map 2 game loads as Map 2 whatever the setting says now', () => {
  setExperiments({ ...experimentDefaults(), sideMap: true });
  const map = newOdinTown(5).world, saved = captureShore(map);
  expect(saved.layout).toBe(ShoreLayout.SideSmall);
  setExperiments({ ...experimentDefaults(), sideMap: false });
  // A slot's checkpoint regenerates the shore from its recipe.
  const restored = restoreShore(saved);
  expect(browOf(restored)?.side).toBe(true);
  const at = gateFromStart(restored);
  expect(at.x).toBeLessThan(-300);
  expect(Math.abs(at.y)).toBeLessThan(100);
  // A whole saved map is shaped again on load and keeps the shore it was laid with.
  const whole = unpackWorld(packWorld(map));
  shapeShore({ world: whole, placed: [], network: new RoadNetwork() });
  forgetPlayArea(whole);
  expect(browOf(whole)?.side).toBe(true);
  expect(gateFromStart(whole).x).toBeLessThan(-300);
});

it('a Map 2 game saved before the smaller valley keeps its wider one', () => {
  setExperiments({ ...experimentDefaults(), sideMap: true });
  const small = playArea(newOdinTown(5).world).land, wide = restoreShore({ ...captureShore(newOdinTown(5).world), layout: ShoreLayout.Side, absolute: true, resources: [] });
  expect(browOf(wide)?.scale).toBeUndefined();
  expect(playArea(wide).land).toBeGreaterThan(small * 1.4);
});

it('spreads the World Tree to the left of its foot on Map 2, off the ground anyone walks', () => {
  setExperiments({ ...experimentDefaults(), sideMap: true });
  for (const seed of [5, 11, 42]) {
    const map = newOdinTown(seed).world, foot = worldTreeFoot(map)!, base = project(foot.x, foot.y), plan = branchPlan(map),
      area = playArea(map), W = area.width;
    expect(branchCovers(base, { x: base.x - 900, y: base.y - 900 }, 0, plan)).toBe(true);
    expect(branchCovers(base, { x: base.x + 900, y: base.y - 600 }, 0, plan)).toBe(false);
    for (let cell = 0; cell < area.inside.length; ++cell) {
      const terrain = map.tiles[cell].terrain;
      if (!area.inside[cell] || isWater(terrain) || unsafeGround(terrain)) continue;
      expect(branchCovers(base, project((cell % W) + 0.5, Math.floor(cell / W) + 0.5), 0, plan), `seed ${seed} cell ${cell}`).toBe(false);
    }
  }
});
