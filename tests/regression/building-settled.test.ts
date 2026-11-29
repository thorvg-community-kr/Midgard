// A standing building is drawn from a still of its rise's last frame (building-settled.ts): it must paint the same
// pixels as the rise at that frame, with nothing keyframed, no gradient and far fewer paths for ThorVG to prepare.
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { Structure } from '../../packages/engine/src/building-catalog';
import { riseAnimation } from '../../packages/native-renderer/src/building-assets';
import { settledBuilding } from '../../packages/native-renderer/src/building-settled';

class PixelBuffer {
  constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
}
class MemoryCanvas {
  pixels = new Uint8ClampedArray(0);
  constructor(public width: number, public height: number) {}
  getContext() {
    return { putImageData: (image: PixelBuffer) => (this.pixels = image.data.slice()), clearRect: () => this.pixels.fill(0) };
  }
}
let tvg: ThorVGNamespace;
beforeAll(async () => {
  vi.stubGlobal('OffscreenCanvas', MemoryCanvas);
  vi.stubGlobal('ImageData', PixelBuffer);
  const wasm = readFileSync('node_modules/@thorvg/webcanvas/dist/thorvg.wasm');
  tvg = await ThorVG.init({ renderer: 'sw', locateFile: () => `data:application/wasm;base64,${wasm.toString('base64')}` });
}, 15000);
afterAll(() => {
  tvg?.term();
  vi.unstubAllGlobals();
});
/** The Lottie at `frame`, four times its size (about the closest zoom of the game), as RGBA. */
function draw(json: string, frame: number, width: number, height: number): Uint8ClampedArray {
  const scale = 4,
    target = new MemoryCanvas(width * scale, height * scale),
    canvas = new tvg.Canvas(target as unknown as OffscreenCanvas, { width: width * scale, height: height * scale, enableDevicePixelRatio: false }),
    animation = new tvg.Animation().load(json);
  try {
    animation.frame(frame);
    canvas.add(animation.picture!.scale(scale));
    canvas.update().render();
    return target.pixels.slice();
  } finally {
    animation.dispose();
    canvas.destroy();
  }
}
const kinds = [Structure.Camp, Structure.Tent, Structure.Cottage, Structure.Storehouse, Structure.Watchtower, Structure.Keep];
it.each(kinds.map((kind) => [Structure[kind], kind] as const))('a standing %s paints what its rise ends on', (_, kind) => {
  const rise = riseAnimation(kind, 0, [], 0),
    last = rise.frames - 1,
    still = settledBuilding(rise.json, last);
  expect(still).not.toMatch(/"a":1/);
  expect(still).not.toMatch(/"ty":"gf"/);
  const paths = (json: string) => json.match(/"ty":"sh"/g)!.length;
  expect(paths(still)).toBeLessThan(paths(rise.json) * 0.6);
  const a = draw(rise.json, last, rise.width, rise.height),
    b = draw(still, last, rise.width, rise.height);
  // Compared as seen over the ground: a nearly clear edge pixel's colour counts only as much as it covers.
  const seen = (p: Uint8ClampedArray, i: number, c: number) => (p[i + c] * p[i + 3] + 128 * (255 - p[i + 3])) / 255;
  let painted = 0,
    most = 0,
    off = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3]) painted++;
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(seen(a, i, c) - seen(b, i, c)));
    most = Math.max(most, d);
    if (d > 4) off++;
  }
  // It drew the building (the rise lays no soil floor: the ground painter lays the plot), at four times its size.
  expect(painted).toBeGreaterThan(10000);
  // Where two faces of one tone now fill as one outline, the smoothing of the edge they shared may shift a little.
  expect(most).toBeLessThanOrEqual(16);
  expect(off).toBeLessThanOrEqual(painted / 2000);
});
