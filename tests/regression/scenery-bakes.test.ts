import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { ThorVGNamespace } from '@thorvg/webcanvas';
import { Camera } from '../../packages/engine/src/geometry';
import { PictureNode, SceneNode, ShapeNode } from '../../packages/native-renderer/src/paint';
import { registerScenery } from '../../packages/native-renderer/src/scenery-batches';
import { showTreeCards } from '../../packages/native-renderer/src/tree-cards';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { Rect } from '../../packages/native-ui/src/types';

const rect = vi.fn();
const read = vi.fn((_x: number, _y: number, width: number, height: number) => ({
  data: new Uint8ClampedArray(width * height * 4).fill(255),
}));
let GroundBake: typeof import('../../packages/native-renderer/src/ground-bake').GroundBake;

beforeAll(async () => {
  vi.stubGlobal('Path2D', class { rect = rect; });
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(public width: number, public height: number) {}
    getContext() {
      return { setTransform() {}, clearRect() {}, fill() {}, getImageData: read };
    }
  });
  ({ GroundBake } = await import('../../packages/native-renderer/src/ground-bake'));
});
beforeEach(() => {
  rect.mockClear();
  read.mockClear();
  vi.spyOn(performance, 'now').mockReturnValue(0);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => vi.unstubAllGlobals());

it('keeps nearby scenery sharp and reuses a card at its supported zoom', () => {
  const world = new WorldRendererState({} as ThorVGNamespace);
  world.view = new Camera(0, 0, 3);
  world.viewWidth = 400;
  world.viewHeight = 300;
  world.pixelRatio = 1;
  const outline = new ShapeNode().appendRect(-8, -12, 16, 24).fill(40, 80, 60);
  const tree = new SceneNode().add(outline);
  registerScenery(tree, new Rect(-8, -12, 16, 24));
  world.rowTrees = [new SceneNode().add(tree)];

  showTreeCards(world);
  const card = tree.children.find((child) => child instanceof PictureNode)!;
  expect(card.alpha).toBe(255);
  expect(outline.alpha).toBe(0);
  expect(read).toHaveBeenCalledTimes(1);

  world.view.zoom = 12;
  world.pixelRatio = 2;
  showTreeCards(world);
  showTreeCards(world);
  expect(card.alpha).toBe(0);
  expect(outline.alpha).toBe(255);
  expect(read).toHaveBeenCalledTimes(1);

  world.view.zoom = 3;
  world.pixelRatio = 1;
  showTreeCards(world);
  expect(card.alpha).toBe(255);
  expect(outline.alpha).toBe(0);
  expect(read).toHaveBeenCalledTimes(1);
});

it('retains a distant scenery card at the highest available density', () => {
  const world = new WorldRendererState({} as ThorVGNamespace);
  world.view = new Camera(0, 0, 12);
  world.pixelRatio = 2;
  const peak = new SceneNode().add(new ShapeNode().appendRect(0, 0, 12, 24).fill(80, 80, 70));
  peak.shaded({ tone: [40, 50, 65], strength: 128 });
  world.rowTrees = [new SceneNode().add(peak)];

  showTreeCards(world);
  const card = peak.children.find((child) => child instanceof PictureNode)!;
  showTreeCards(world);
  expect(peak.children).toContain(card);
  expect(card.alpha).toBe(255);
  expect(read).toHaveBeenCalledTimes(1);
});

it('reuses each ground outline across tiles and rebuilds it after the contour changes', () => {
  const ground = new SceneNode();
  const bands = Array.from({ length: 8 }, () => new ShapeNode().appendRect(-600, -600, 1200, 1200).fill(70, 100, 75));
  for (const band of bands) ground.add(band);
  const bake = new GroundBake(ground);
  const view = { left: 8, top: 8, right: 24, bottom: 24 };
  const exact = { left: -1024, top: -1024, right: 1024, bottom: 1024 };

  bake.update(view, 1, exact, 0);
  expect(read.mock.calls.length).toBeGreaterThan(1);
  expect(rect).toHaveBeenCalledTimes(8);

  bands[0].fill(65, 95, 70);
  bake.update(view, 1, exact, 1 / 60);
  expect(rect).toHaveBeenCalledTimes(8);

  bands[0].reset().appendRect(-450, -450, 900, 900);
  bake.update(view, 1.5, exact, 0.1);
  bake.update(view, 2, exact, 0.2);
  expect(rect).toHaveBeenCalledTimes(8);
  bake.update(view, 2, exact, 0.35);
  expect(rect).toHaveBeenCalledTimes(9);
  expect(rect).toHaveBeenLastCalledWith(-450, -450, 900, 900);
});
