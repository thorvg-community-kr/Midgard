import { describe, expect, it } from 'vitest';
import { bandPressRules, pressFor } from '../../packages/engine/src/band-press';

describe('the day follows the band', () => {
  it('is one at the expected power and clamped either side', () => {
    expect(pressFor(bandPressRules.expected[6], 7)).toBeCloseTo(1, 6);
    expect(pressFor(0, 3)).toBe(0.75);
    expect(pressFor(1e9, 3)).toBe(2.5);
    expect(pressFor(bandPressRules.expected[6] * 2, 7)).toBeCloseTo(2 ** 0.8, 6);
  });
});
