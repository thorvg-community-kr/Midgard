import { describe, expect, it } from 'vitest';
import { CurveCode, Curves } from '../../packages/native-renderer/src/outline-curves';
import { smoothLoop } from '../../packages/native-renderer/src/particles/particle-shapes';
import { particleFleck, particleOutline } from '../../packages/native-renderer/src/particles/particle-outline';
import type { Town } from '../../packages/engine/src/town';
import { particleBudget } from '../../packages/native-renderer/src/particles/particle-budget';
import { Priority } from '../../packages/native-renderer/src/particles/particle-recipe';
import { ParticleSystem } from '../../packages/native-renderer/src/particles/particle-system';
import { recipeOfId } from '../../packages/native-renderer/src/particles/particle-motion';

/** A town that only tells the time. */
const clockAt = (now: { t: number }) => ({ clock: () => now.t }) as unknown as Town;
const countOf = (system: ParticleSystem, name: string) => {
  let n = 0;
  for (let i = 0; i < system.pool.count; i++) if (recipeOfId(system.pool.recipe[i]).name === name) n++;
  return n;
};

describe('the particle pool', () => {
  it('never holds more than its capacity, and a full pool gives way from its lowest priority', () => {
    const now = { t: 10 },
      system = new ParticleSystem(clockAt(now), 5);
    // Smoke fills the whole pool (its own cap lifted for the test).
    for (let k = 0; system.live < particleBudget.capacity; k++)
      system.burst('hearth-smoke', { foot: { x: 3, y: 3 }, seed: k, change: { cap: 1e6 } });
    expect(system.live).toBe(2048);
    // Odin's own leaves are born in the place of smoke; the pool stays at its capacity.
    expect(system.burst('level-leaf', { foot: { x: 3, y: 3 }, seed: 1, change: { count: 2 } })).toBe(2);
    expect(system.live).toBe(2048);
    expect(countOf(system, 'level-leaf')).toBe(2);
    expect(countOf(system, 'hearth-smoke')).toBe(2046);
    // Smoke cannot take the place of anything: with no lower priority left, it is dropped.
    expect(system.burst('hearth-smoke', { foot: { x: 3, y: 3 }, seed: 9, change: { cap: 1e6 } })).toBe(0);
    expect(system.perPriority[Priority.Odin]).toBe(2);
  });
  it('keeps a burst to its recipe cap', () => {
    const system = new ParticleSystem(clockAt({ t: 0 }), 5);
    for (let k = 0; k < 200; k++) system.burst('crowd-chip', { foot: { x: 3, y: 3 }, seed: k, change: { shapes: ['woodChipA'] } });
    expect(countOf(system, 'crowd-chip')).toBe(240);
  });
  it('makes the same burst from the same seed, and another from another', () => {
    const make = (seed: number) => {
      const system = new ParticleSystem(clockAt({ t: 2 }), 7);
      system.burst('death-piece', { foot: { x: 4, y: 6 }, seed, angle: 1 });
      const p = system.pool;
      return [...p.x.slice(0, p.count), ...p.vx.slice(0, p.count), ...p.vy.slice(0, p.count), ...p.size.slice(0, p.count)];
    };
    expect(make(31)).toEqual(make(31));
    expect(make(31)).not.toEqual(make(32));
  });
  it("goes on by the frame clock while the world's clock stands (the title's still scene)", () => {
    const system = new ParticleSystem(clockAt({ t: 0 }), 5),
      smoke = { foot: { x: 3, y: 3 }, seed: 1 };
    system.standing = 0;
    system.stream('fire', 'hearth-smoke', 4, smoke);
    system.standing = 3;
    system.stream('fire', 'hearth-smoke', 4, smoke);
    let newest = -Infinity;
    for (let i = 0; i < system.pool.count; i++) newest = Math.max(newest, system.pool.born[i]);
    // Four a second: the twelfth after the start is born three seconds on, though the world's clock never moved.
    expect(newest).toBe(3);
  });
});

describe('particle outlines', () => {
  it('keeps the area and centre of a fleck and retains contours with holes', () => {
    const loops = [smoothLoop([1, 1, 3, 0, 5, 1, 3, 2], [0, 1, 2, 3])];
    const fleck = particleFleck(loops)!;
    expect(fleck).toBe(particleFleck(loops));
    expect(fleck.width).toBe(4);
    expect(fleck.height).toBe(2);
    const [x0, y0, x1, , , y1] = fleck.path!.points;
    expect((x1 - x0) * (y1 - y0)).toBeCloseTo(4);
    expect((x0 + x1) / 2).toBeCloseTo(3);
    expect((y0 + y1) / 2).toBeCloseTo(1);
    expect(particleFleck([loops[0], loops[0]])).toBeNull();
  });
  it('shares compiled contours and keeps their steep return curves and painter order', () => {
    const loops = [new Float32Array([0, 0, 2, 0, 4, 0, 6, 0, 6, 6, 0, 6, 0, 0])];
    const fine = particleOutline(loops, 0), small = particleOutline(loops, 24);
    expect(particleOutline(loops, 0)).toBe(fine);
    expect(particleOutline(loops, 24)).toBe(small);
    expect([...fine.codes]).toEqual([CurveCode.Move, CurveCode.Cubic, CurveCode.Cubic, CurveCode.Close]);
    expect([...small.codes]).toEqual([CurveCode.Move, CurveCode.Line, CurveCode.Cubic, CurveCode.Close]);
    const batch = new Curves().moveTo(9, 8);
    batch.appendTransformed(fine.codes, fine.points, { x: 10, y: 11, a: 0, b: 2, c: -1, d: 0 });
    expect([...batch.codes.slice(0, batch.commands)]).toEqual([CurveCode.Move, ...fine.codes]);
    expect([...batch.points.slice(0, batch.used)]).toEqual([9, 8, 10, 11, 10, 15, 10, 19, 10, 23, 4, 23, 4, 11, 10, 11]);
  });
});
