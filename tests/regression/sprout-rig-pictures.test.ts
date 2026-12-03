import { afterEach, expect, it, vi } from 'vitest';
import { PictureNode, SceneNode, ShapeNode } from '../../packages/native-renderer/src/paint';
import { beginRigPictures, RigidSproutMount, SproutRigRoot } from '../../packages/native-renderer/src/sprout-rig-pictures';
import { ModularSproutFigure } from '../../packages/native-renderer/src/sprout-modular-figure';
import { newPose, sampleClip, sampleTravel } from '../../packages/native-renderer/src/sprout-skeleton';
import type { WebCanvasAdapter } from '../../packages/native-renderer/src/webcanvas-adapter';

afterEach(() => vi.unstubAllGlobals());

it('shares rigid artwork across bones, keeping each transform and restoring the outlines for fog and enlargement', () => {
  vi.stubGlobal('Path2D', class {
    rect() {}
    moveTo() {}
    lineTo() {}
    bezierCurveTo() {}
    closePath() {}
  });
  const read = vi.fn((_x: number, _y: number, w: number, h: number) => {
    const data = new Uint8ClampedArray(w * h * 4);
    data[(w + 1) * 4 + 3] = 255;
    return { data };
  });
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(readonly width: number, readonly height: number) {}
    getContext() { return { setTransform() {}, clearRect() {}, fill() {}, getImageData: read }; }
  });
  const original = new ShapeNode().appendRect(0, 0, 2, 2).fill(40, 50, 60);
  const other = new ShapeNode().fill(40, 50, 60);
  other.commands = original.commands;
  const a = new RigidSproutMount([original]).translate(80, 40);
  const b = new RigidSproutMount([other]).translate(20, 10);
  const root = new SproutRigRoot().add(a).add(b);
  root.setMounts([a, b]);
  beginRigPictures();
  root.showPictures(true);
  const card = a.children[0] as PictureNode;
  expect(card).toBeInstanceOf(PictureNode);
  expect((b.children[0] as PictureNode).source).toBe(card.source);
  expect(read).toHaveBeenCalledTimes(1);
  expect(card.matrix[2]).toBe(-1);
  expect(a.matrix[2]).toBe(80);
  // A quarter turn and a reflection. Only texel (1, 1) of the padded 4x4 picture is opaque.
  const corners = [{ x: 8, y: 12 }, { x: 8, y: 8 }, { x: 4, y: 8 }, { x: 4, y: 12 }];
  const adapter = { pictureCorners: () => corners } as unknown as WebCanvasAdapter;
  expect(root.covers({ x: 6, y: 10, w: 1, h: 1 }, adapter)).toBe(true);
  expect(root.covers({ x: 4, y: 8, w: 1, h: 1 }, adapter)).toBe(false);
  for (const corner of corners) { corner.x += .4; corner.y += .4; }
  expect(root.covers({ x: 6, y: 10, w: 1, h: 1 }, adapter)).toBe(false);
  root.shaded({ tone: [20, 40, 100], strength: 100 });
  expect(a.children).toEqual([original]);
  root.shaded(undefined);
  expect(a.children[0]).toBe(card);
  root.showPictures(false);
  expect(b.children).toEqual([other]);

  const bones = [a, b];
  root.showPictures(true, 6);
  root.showDrawing(bones, 'guard');
  const holder = root.children[0] as SceneNode, guard = root.children[1] as PictureNode;
  expect(holder.children).toBe(bones);
  expect(holder.alpha).toBe(0);
  expect(guard).toBeInstanceOf(PictureNode);
  expect(guard.colorSpace).toBe('ABGR8888S');
  const twin = new SproutRigRoot();
  const sameBones = [new SceneNode().add(original).translate(80, 40), new SceneNode().add(other).translate(20, 10)];
  twin.showPictures(true, 6);
  twin.showDrawing(sameBones, 'guard');
  expect((twin.children[1] as PictureNode).source).toBe(guard.source);
  expect(read).toHaveBeenCalledTimes(2);
  root.showDrawing(bones);
  expect(root.children).toEqual([holder]);
  expect(holder.alpha).toBe(255);
  root.showDrawing(bones, 'guard');
  expect(root.children[1]).toBe(guard);
  root.shaded({ tone: [100, 90, 0], strength: 128 });
  expect(root.children).toBe(bones);
  expect(a.children).toEqual([original]);
  root.shaded(undefined);
  root.showDrawing(bones, 'guard');
  root.showPictures(false);
  expect(root.children).toBe(bones);

  const figure = new ModularSproutFigure({ person: 3, type: 'warrior', shield: 'wood' }, 'fine', true);
  const peer = new ModularSproutFigure(figure.look, 'fine', true);
  beginRigPictures();
  const walking = sampleTravel(newPose(), 'walk', 9 / 23);
  for (const child of [figure, peer]) {
    child.root.showPictures(true, 6);
    child.pose(walking, true);
  }
  const walk = figure.root.children[1] as PictureNode;
  expect(walk).toBeInstanceOf(PictureNode);
  expect((peer.root.children[1] as PictureNode).source).toBe(walk.source);
  figure.root.showPictures(true, 12);
  figure.pose(walking, true);
  expect(figure.root.children).toHaveLength(1);
  expect(figure.root.children[0].alpha).toBe(255);
  figure.root.showPictures(true, 6);
  figure.pose(walking, true);
  expect(figure.root.children[1]).toBe(walk);
  beginRigPictures();
  figure.pose(sampleClip(newPose(), 'idle', 3 / 24), true);
  expect(figure.root.children[1]).toBeInstanceOf(PictureNode);
  expect(figure.root.children[1]).not.toBe(walk);
  figure.pose(sampleClip(newPose(), 'cut', .37), true);
  expect(figure.root.children).toHaveLength(1);
  expect(figure.root.children[0].alpha).toBe(255);
});
