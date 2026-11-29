import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { Camera, project } from '../../packages/engine/src/geometry';
import { Traffic } from '../../packages/engine/src/traffic';
import { Preview } from '../../packages/engine/src/game-tools';
import { WorldRenderer } from '../../packages/native-renderer/src/world-renderer';
import { monsterParts } from '../../packages/native-renderer/src/world-sprites';
import { loadSavedTown } from '../../apps/web/src/native/game-application';

class PixelBuffer {
  constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
}
class MemoryCanvas {
  constructor(public width: number, public height: number) {}
  getContext() {
    return { putImageData: () => {}, clearRect: () => {} };
  }
}
let tvg: ThorVGNamespace;
beforeAll(async () => {
  vi.stubGlobal('OffscreenCanvas', MemoryCanvas);
  vi.stubGlobal('ImageData', PixelBuffer);
  const bytes = readFileSync('node_modules/@thorvg/webcanvas/dist/thorvg.wasm');
  tvg = await ThorVG.init({ renderer: 'sw', locateFile: () => `data:application/wasm;base64,${bytes.toString('base64')}` });
  for (const font of ['DejaVuSans', 'DejaVuSans-Bold'])
    tvg.Font.load(font, new Uint8Array(readFileSync(`public/assets/native-fonts/${font}.ttf`)));
});
afterAll(() => {
  tvg.term();
  vi.unstubAllGlobals();
});

it('loads old saves one after another into a running game and ticks and draws each', () => {
  // Their creatures share ids: a monster of one game and an animal of the next once wore the same sprite.
  const renderer = new WorldRenderer(tvg), preview = new Preview();
  let clock = 0;
  for (const fixture of ['outdoor-monsters-v27', 'mixed-ranches-v24', 'outdoor-siege-v25', 'native-v7']) {
    const town = loadSavedTown(
      gunzipSync(readFileSync(new URL(`./fixtures/${fixture}.goldfantasy.gz`, import.meta.url))).toString(),
    );
    const at = town.camp()?.center ?? town.map().camp(), view = project(at.x, at.y),
      camera = new Camera(view.x, view.y, 1), traffic = new Traffic(town.map().seed());
    for (let frame = 0; frame < 30; frame++) {
      town.advance(0.1);
      renderer.update(town, traffic, camera, 1200, 760, (clock += 0.1), preview, []);
    }
    const drawnAsMonsters = town.wildlife().filter(animal => {
      const sprite = renderer.beasts.get(animal.id);
      return sprite && monsterParts(sprite.paint);
    });
    expect(drawnAsMonsters.map(animal => animal.id), fixture).toEqual([]);
  }
  renderer.dispose();
}, 120000);
