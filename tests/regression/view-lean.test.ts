// Near the rim of the play area the view leans toward the land beyond: straight up on the shore by the World Tree,
// out along the way in at an entry, easing to nothing away from the rim, so the follow never jumps.
import { describe, expect, it } from 'vitest';
import type { PlayArea } from '../../packages/engine/src/play-area';
import { viewLean } from '../../apps/web/src/native/view-lean';

// The second way in is the one the horde comes by; the first brings nobody, and the view does not lean toward it.
const area = {
  shore: { x: 10, y: 10 },
  entries: [
    { gate: { x: 10, y: 30 }, mouth: { x: 4, y: 36 }, width: 4 },
    { gate: { x: 30, y: 10 }, mouth: { x: 36, y: 15 }, width: 4 },
  ],
  way: 1,
} as unknown as PlayArea;
const half = { w: 300, h: 200 };

describe('the view leans toward the land beyond', () => {
  it('leans straight up over the World Tree on its shore', () => {
    const lean = viewLean(area, { x: 10, y: 10 }, half);
    expect(lean.x).toBeCloseTo(0, 6);
    expect(lean.y).toBeCloseTo(-90, 6);
  });
  it('leans out along the one way in, and not at a way nobody comes by', () => {
    const lean = viewLean(area, { x: 30, y: 10 }, half);
    expect(lean.x).toBeCloseTo(16.1, 1);
    expect(lean.y).toBeCloseTo(59.03, 1);
    expect(viewLean(area, { x: 10, y: 30 }, half)).toEqual({ x: 0, y: 0 });
  });
  it('eases in by how near the rim Odin stands, and does not lean in the middle', () => {
    expect(viewLean(area, { x: 10, y: 15.75 }, half).y).toBeCloseTo(-45, 6);
    expect(viewLean(area, { x: 20, y: 30 }, half)).toEqual({ x: 0, y: 0 });
  });
});
