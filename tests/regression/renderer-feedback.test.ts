import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { Person, Monster, Calling, Role, Race } from '../../packages/engine/src/person';
import { point } from '../../packages/engine/src/geometry';
import { Traffic } from '../../packages/engine/src/traffic';
import { Town } from '../../packages/engine/src/town';
import { SceneNode, ShapeNode, AnimationNode } from '../../packages/native-renderer/src/paint';
import { Structure } from '../../packages/engine/src/building-catalog';
import { riseAnimation } from '../../packages/native-renderer/src/building-assets';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { moveAgents } from '../../packages/native-renderer/src/world-people';
import { WebCanvasAdapter } from '../../packages/native-renderer/src/webcanvas-adapter';
import { breedOf, monsterBite } from '../../packages/engine/src/town-monsters';

class Pixels {
  constructor(
    public data: Uint8ClampedArray,
    public width: number,
    public height: number,
  ) {}
}
class MemoryCanvas {
  pixels: Uint8ClampedArray;
  constructor(
    public width: number,
    public height: number,
  ) {
    this.pixels = new Uint8ClampedArray(width * height * 4);
  }
  getContext() {
    return {
      putImageData: (p: Pixels) => {
        this.pixels = p.data.slice();
      },
      clearRect: () => this.pixels.fill(0),
    };
  }
}
let tvg: ThorVGNamespace;
beforeAll(async () => {
  vi.stubGlobal('OffscreenCanvas', MemoryCanvas);
  vi.stubGlobal('ImageData', Pixels);
  const bytes = readFileSync('node_modules/@thorvg/webcanvas/dist/thorvg.wasm');
  tvg = await ThorVG.init({
    renderer: 'sw',
    locateFile: () => `data:application/wasm;base64,${bytes.toString('base64')}`,
  });
});
afterAll(() => {
  tvg.term();
  vi.unstubAllGlobals();
});
function surface(width: number, height: number) {
  const target = new MemoryCanvas(width, height),
    canvas = new tvg.Canvas(target as any, { width, height, enableDevicePixelRatio: false });
  const adapter = new WebCanvasAdapter(tvg),
    root = new SceneNode();
  root.add(new ShapeNode().appendRect(0, 0, width, height).fill(84, 101, 86));
  return {
    root,
    adapter,
    target,
    draw(name: string) {
      canvas.remove();
      canvas.add(adapter.sync(root));
      adapter.collect([root]);
      canvas.update().render();
      if (process.env.CAPTURE_FEEDBACK) {
        mkdirSync('artifacts/renderer-feedback', { recursive: true });
        writeFileSync(
          `artifacts/renderer-feedback/${process.env.CAPTURE_FEEDBACK}-${name}-${width}x${height}.rgba`,
          target.pixels,
        );
      }
    },
    dispose() {
      canvas.remove();
      adapter.dispose();
      canvas.destroy();
    },
  };
}
function actor() {
  return new Person(0, 'Resident', Role.Resident, Calling.Warrior, Race.Human, 499096, point(6, 6));
}
it('faces the victim through a bite even when a crowd nudges the monster the other way', () => {
  const town = new Town(5, 64), s = new WorldRendererState(tvg), prey = actor();
  town.folk = [];
  town.animals = [];
  const beast = new Monster(9, 0, point(6.5, 6));
  town.beasts = [beast];
  s.rows = Array.from({ length: 64 }, () => new SceneNode());
  s.currentVisibility.sample = () => 255;
  try {
    monsterBite(town, beast, prey, breedOf(town.map().dungeons()[0].kind));
    for (let i = 0; i < 4; ++i) {
      town.time += 0.04;
      beast.position = point(6.5 + (i % 2) * 0.02, 6);
      moveAgents(s, town, new Traffic(5), town.time, []);
      expect(s.beasts.get(beast.id)!.paint.matrix[0]).toBeLessThan(0);
    }
    // A second contact almost directly below the monster in the isometric view keeps its facing.
    prey.position = point(beast.position.x + 0.41, beast.position.y + 0.4);
    monsterBite(town, beast, prey, breedOf(town.map().dungeons()[0].kind));
    moveAgents(s, town, new Traffic(5), town.time, []);
    expect(s.beasts.get(beast.id)!.paint.matrix[0]).toBeLessThan(0);
  } finally {
    s.adapter.dispose();
  }
});

it('renders the altar through its actual build asset in every quarter turn', () => {
  const view = surface(800, 280);
  try {
    for (let i = 0; i < 4; ++i) {
      const layout = riseAnimation(Structure.Shrine, 5, [], (i * Math.PI) / 2),
        picture = new AnimationNode(layout.json).frame(layout.frames - 1),
        group = new SceneNode().transform([2.4, 0, i * 200 + 100, 0, 2.4, 205, 0, 0, 1]);
      picture.translate(-layout.originX, -layout.originY);
      group.add(picture);
      view.root.add(group);
      expect(layout.frames).toBeGreaterThan(0);
    }
    view.draw('altar');
  } finally {
    view.dispose();
  }
});
