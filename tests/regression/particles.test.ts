import { describe, expect, it } from 'vitest';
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
  it('replaces its oldest mark on the ground at its cap', () => {
    const now = { t: 0 },
      system = new ParticleSystem(clockAt(now), 5);
    for (let k = 0; k < 45; k++) {
      now.t = k * 0.1;
      system.burst('death-mark', { foot: { x: 3, y: 3 }, seed: k });
    }
    expect(countOf(system, 'death-mark')).toBe(40);
    let oldest = Infinity;
    for (let i = 0; i < system.pool.count; i++) oldest = Math.min(oldest, system.pool.born[i]);
    expect(oldest).toBeCloseTo(0.5, 5);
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
