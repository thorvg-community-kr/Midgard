import { describe, expect, it } from 'vitest';
import { Pollution } from '../../packages/engine/src/pollution';
import { PollutionBands } from '../../packages/native-renderer/src/world-pollution';

// A grid of 4 by 12 cells, cut into bands of three rows: 0-2, 3-5, 6-8, 9-11.
function grid(): Pollution {
  const ground = new Pollution();
  ground.columns = 4;
  ground.rows = 12;
  ground.level = new Float32Array(48);
  ground.polluted = new Uint8Array(48);
  ground.ground = new Uint8Array(48).fill(1);
  ground.rowRevision = new Uint32Array(12);
  ground.key = 'test';
  return ground;
}
/** Plays `seconds` of frames and gives back the bands drawn in them. */
function play(ground: Pollution, bands: PollutionBands, from: number, seconds: number): Set<number> {
  const drawn = new Set<number>();
  for (let at = from; at < from + seconds; at += 1 / 60) {
    bands.step(ground, 1 / 60, false);
    for (const band of bands.due(at)) {
      bands.drawn(band, at);
      drawn.add(band);
    }
  }
  return drawn;
}
function change(ground: Pollution, row: number, column: number, polluted: boolean): void {
  ground.polluted[row * ground.columns + column] = polluted ? 1 : 0;
  ground.rowRevision[row] = ++ground.revision;
}

describe('polluted ground is drawn again band by band', () => {
  it('draws again only the bands a changed cell reaches, and none once it has eased', () => {
    const ground = grid(),
      bands = new PollutionBands(ground);
    expect([...play(ground, bands, 0, 1)]).toEqual([0, 1, 2, 3]);
    change(ground, 7, 1, true);
    expect([...play(ground, bands, 1, 2)].sort()).toEqual([1, 2, 3]);
    expect(bands.shown[7 * 4 + 1]).toBe(1);
    expect(play(ground, bands, 3, 1).size).toBe(0);
    change(ground, 6, 2, true);
    expect([...play(ground, bands, 4, 2)].sort()).toEqual([1, 2]);
    change(ground, 7, 1, false);
    expect([...play(ground, bands, 6, 2)].sort()).toEqual([1, 2, 3]);
    expect(bands.shown[7 * 4 + 1]).toBe(0);
  });
});
