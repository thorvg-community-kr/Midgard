import { describe, expect, it } from 'vitest';
import { lineSpine, ribbon, trailPose, trailRecipes } from '../../packages/native-renderer/src/particles/trail-ribbon';

/** Records the outlines a ribbon writes: the end point of each curve, and that every step is a curve. */
function sink() {
  const loops: [number, number][][] = [[]];
  let lines = 0;
  return {
    loops,
    get lines() {
      return lines;
    },
    moveTo(x: number, y: number) {
      loops[loops.length - 1].push([x, y]);
    },
    lineTo() {
      lines++;
    },
    cubicTo(_x1: number, _y1: number, _x2: number, _y2: number, x: number, y: number) {
      loops[loops.length - 1].push([x, y]);
    },
    close() {
      loops.push([]);
    },
  };
}

describe('trail ribbons', () => {
  it('are one closed outline of smooth curves with sharp tips at both ends and their full width in the middle', () => {
    const out = sink();
    ribbon(out, lineSpine(0, 0, 100, 0), { width: 10, tail: 0.5, head: 0.5 }, 0, 1, 9);
    const [loop] = out.loops;
    expect(out.loops).toHaveLength(2);
    expect(out.lines).toBe(0);
    // The start and the sixteen curves through the edges, back to the start.
    expect(loop).toHaveLength(17);
    expect(loop[0]).toEqual([0, 0]);
    expect(loop[8]).toEqual([100, 0]);
    expect(loop[16]).toEqual([0, 0]);
    expect(Math.max(...loop.map(([, y]) => Math.abs(y)))).toBeCloseTo(5, 5);
  });

  it('grow along their way, then break into pieces that thin, and end', () => {
    const sword = trailRecipes.swordArc;
    const whole = trailPose(sword, 4 / 60, 1);
    expect(whole.pieces).toHaveLength(2);
    expect(whole.width).toBeCloseTo(1, 5);
    const broken = trailPose(sword, 10 / 60, 1);
    expect(broken.pieces).toHaveLength(4);
    expect(broken.pieces[1]).toBeLessThan(broken.pieces[2]);
    expect(broken.width).toBeLessThan(0.5);
    expect(trailPose(sword, 16 / 60, 1).alive).toBe(false);
  });
});
