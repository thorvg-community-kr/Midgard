import { describe, expect, it } from 'vitest';
import { sunlight, treeShadow } from '../../packages/native-renderer/src/cast-shadows';
import { fireShadows } from '../../packages/native-renderer/src/fire-light';
import { Curves } from '../../packages/native-renderer/src/outline-curves';
import { TreeKind, type Tree } from '../../packages/native-renderer/src/tree-painter';
import { project } from '../../packages/engine/src/geometry';

const fir: Tree = { kind: TreeKind.Fir, foot: { x: 10, y: 10 }, size: 1, slender: 1, lean: 0, variant: 0.7 };
/** The x and y of every point of a shadow's outlines. */
function points(light: ReturnType<typeof sunlight>): { x: number; y: number }[] {
  const curves = new Curves();
  treeShadow(fir).cast(curves, light);
  return Array.from({ length: curves.pointCount }, (_, i) => ({ x: curves.points[2 * i], y: curves.points[2 * i + 1] }));
}

describe('shadows of what stands', () => {
  it('falls to the right of a tree, short at noon, long up the screen in the morning and down it in the evening', () => {
    const foot = project(10, 10),
      far = (light: ReturnType<typeof sunlight>) => points(light).reduce((a, p) => (p.x > a.x ? p : a));
    const noon = far(sunlight(0.5, 0.25, 0)),
      morning = far(sunlight(0.3, 0.25, 0)),
      evening = far(sunlight(0.7, 0.25, 0));
    expect(noon.x - foot.x).toBeGreaterThan(20);
    expect(Math.abs(noon.y - foot.y)).toBeLessThan(4);
    expect(morning.x - foot.x).toBeGreaterThan(noon.x - foot.x + 15);
    expect(morning.y).toBeLessThan(foot.y - 10);
    expect(evening.y).toBeGreaterThan(foot.y + 10);
    // Nothing of it reaches left of the trunk's foot by more than the canopy's half width.
    expect(Math.min(...points(sunlight(0.5, 0.25, 0)).map((p) => p.x))).toBeGreaterThan(foot.x - 14);
  });
  it('fades out at night and under rain', () => {
    expect(sunlight(0.5, 0.25, 0).strength).toBe(1);
    expect(sunlight(0.95, 0.25, 1).strength).toBe(0);
    expect(sunlight(0.5, 0.25, 0, 0.3).strength).toBeCloseTo(0.3);
  });
});

describe('a fire at night', () => {
  const block = (height: number) => ({
    middle: { x: 35, y: 0 },
    height,
    outline: [{ x: 30, y: -5 }, { x: 40, y: -5 }, { x: 40, y: 5 }, { x: 30, y: 5 }],
  });
  const reach = (shadows: number[][]) => Math.max(...shadows.flatMap((s) => s.filter((_, i) => i % 2 === 0)));
  it('throws what stands in its light away from it, out of the light when taller than the flame', () => {
    // A block 30 to 40 pixels right of a flame 20 high whose light reaches 100.
    const tall = fireShadows({ x: 0, y: 0 }, 0.5, 100, 20, [block(40)]);
    expect(Math.min(...tall[0].filter((_, i) => i % 2 === 0))).toBeGreaterThanOrEqual(30 - 1e-6);
    expect(reach(tall)).toBeGreaterThan(100);
  });
  it('throws a low thing a short shadow, longer the farther it stands', () => {
    const low = reach(fireShadows({ x: 0, y: 0 }, 0.5, 100, 20, [block(5)]));
    expect(low).toBeCloseTo(40 * (1 + 5 / 15), 3);
  });
  it('leaves what is out of its reach alone', () => {
    expect(fireShadows({ x: -200, y: 0 }, 0.5, 100, 20, [block(40)])).toEqual([]);
  });
});
