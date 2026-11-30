// The best run is kept in this browser: the longest held and the most felled, each on its own.
import { describe, expect, it } from 'vitest';

describe('the best run', () => {
  it('keeps the longest held and the most felled, and says what a run beat', async () => {
    const kept = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    } as Storage;
    const { bestRun, keepRun } = await import('../../apps/web/src/native/best-run');
    expect(bestRun()).toBe(null);
    expect(keepRun(600, 100)).toEqual({ held: false, felled: false });
    expect(keepRun(500, 200)).toEqual({ held: false, felled: true });
    expect(keepRun(700, 150)).toEqual({ held: true, felled: false });
    expect(JSON.parse(kept.get('midgard.best')!)).toEqual({ held: 700, felled: 200 });
  });
});
