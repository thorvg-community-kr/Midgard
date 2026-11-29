import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf, steerOdin, walkOdin } from '../../packages/engine/src/odin-player';
import { normalized, point, project, unproject, type Point } from '../../packages/engine/src/geometry';
import { Terrain } from '../../packages/engine/src/world-types';
import type { Town } from '../../packages/engine/src/town';

const dt = 1 / 60;
/** Screen directions as the keys give them: right, down-right, down and so on round. */
const ways = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

function field(): Town {
  const town = newOdinTown(5),
    at = town.world.camp();
  for (let y = Math.floor(at.y) - 20; y < at.y + 20; ++y)
    for (let x = Math.floor(at.x) - 20; x < at.x + 20; ++x)
      Object.assign(town.world.at(x, y), { terrain: Terrain.Grass, trees: 0, dungeon: -1, revealed: true });
  town.beasts.length = 0;
  ++town.changes;
  odinOf(town)!.position = point(Math.floor(at.x) + 0.5, Math.floor(at.y) + 0.5);
  town.advance(0.5);
  return town;
}
/** Px a second on screen at zoom 1 over the second after half a second of walking. */
function screenSpeed(town: Town): number {
  const odin = odinOf(town)!;
  for (let i = 0; i < 30; ++i) town.advance(dt);
  const from: Point = { ...odin.position };
  for (let i = 0; i < 60; ++i) town.advance(dt);
  const a = project(from.x, from.y),
    b = project(odin.position.x, odin.position.y);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

describe("Odin's speed on screen", () => {
  it('is the same up, down, across and on the diagonals, by keys and along a click-walk', () => {
    for (const [kx, ky] of ways) {
      const town = field();
      steerOdin(town, unproject(kx, ky));
      expect(screenSpeed(town)).toBeCloseTo(84.6, 0);
    }
    for (const [kx, ky] of ways) {
      const town = field(),
        odin = odinOf(town)!,
        way = normalized(unproject(kx, ky));
      walkOdin(town, point(odin.position.x + way.x * 8, odin.position.y + way.y * 8));
      expect(screenSpeed(town)).toBeCloseTo(84.6, 0);
    }
  });
});
