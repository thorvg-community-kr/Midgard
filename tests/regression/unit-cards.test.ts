import { afterEach, expect, it, vi } from 'vitest';
import { cardRules, registerMonsterShadow, nextCardFrame, showMonsterCard } from '../../packages/native-renderer/src/monster-cards';
import { PictureNode, SceneNode, ShapeNode, type Matrix } from '../../packages/native-renderer/src/paint';
import { Rings } from '../../packages/native-renderer/src/outline-rings';
import { crowdFrame, prepareCrowdPicture } from '../../packages/native-renderer/src/sprout-crowd-picture';

afterEach(() => vi.unstubAllGlobals());

it('keeps the other horde poses ready when one new picture exceeds the cache budget', () => {
  const read = vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }));
  vi.stubGlobal('Path2D', class { rect() {} });
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(readonly width: number, readonly height: number) {}
    getContext() { return { setTransform() {}, clearRect() {}, fill() {}, getImageData: read }; }
  });
  const skin = new SceneNode().add(new ShapeNode().appendRect(0, 0, 2, 2).fill(20, 40, 60));
  const body = new SceneNode().add(skin);
  const show = (pose: Matrix[]) => expect(showMonsterCard(body, skin, 'horde', pose, 4, () => {})).toBe(true);
  const oldest: Matrix[] = [], second: Matrix[] = [], newest: Matrix[] = [];
  const original = cardRules.mostBytes;
  try {
    nextCardFrame();
    show(oldest);
    const picture = body.children.find(child => child instanceof PictureNode)!;
    cardRules.mostBytes = picture.data.length * 2;
    show(second);
    show(newest);
    expect(read).toHaveBeenCalledTimes(3);
    show(second);
    expect(read).toHaveBeenCalledTimes(3);
    show(oldest);
    expect(read).toHaveBeenCalledTimes(4);
  } finally {
    cardRules.mostBytes = original;
  }
});

it('keeps premultiplied edge colours and clears the previous crowd pose from the scanlines', () => {
  const body = new SceneNode();
  const square = (size: number) => new Rings().corner(0, 0).corner(size, 0).corner(size, size).corner(0, size).close();
  const normal = { ink: [100, 44, 12] as const, rings: square(.25) };
  const small = { ink: [24, 56, 88] as const, rings: square(.125) };
  const center = (picture: PictureNode) => [...picture.data.slice(16, 20)];
  const budget = { left: 2 };
  crowdFrame(body, 'overlap', [normal, small]);
  const overlapped = prepareCrowdPicture(body, budget)!;
  expect(center(overlapped)).toEqual([81, 47, 31, 255]);
  crowdFrame(body, 'partial', [small]);
  expect(center(prepareCrowdPicture(body, budget)!)).toEqual([6, 14, 22, 64]);
  expect(center(overlapped)).toEqual([81, 47, 31, 255]);
});

it('shares a horde shadow image across bodies while preserving independent recoil, throws and close-up art', () => {
  const ellipse = vi.fn();
  vi.stubGlobal('Path2D', class { rect() {} });
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(readonly width: number, readonly height: number) {}
    getContext() {
      return {
        setTransform() {}, clearRect() {}, fill() {}, beginPath() {}, ellipse,
        getImageData(_x: number, _y: number, w: number, h: number) {
          return { data: new Uint8ClampedArray(w * h * 4) };
        },
      };
    }
  });
  const agent = () => {
    const skin = new SceneNode().add(new ShapeNode().appendRect(0, -2, 2, 2).fill(20, 40, 60));
    const body = new SceneNode().add(skin);
    const shadow = new ShapeNode().appendCircle(0, 0, 5.5, 2.25).fill(0, 0, 0, 110);
    const root = new SceneNode().add(shadow).add(body);
    registerMonsterShadow(root, body, shadow);
    return { body, root, skin, shadow };
  };
  nextCardFrame();
  const a = agent(), b = agent(), pose: Matrix[] = [];
  const show = (unit: typeof a, density: number) => showMonsterCard(unit.body, unit.skin, 'oval', pose, density, () => {});
  show(a, 4);
  show(b, 4);
  const image = a.root.children[0] as PictureNode, other = b.root.children[0] as PictureNode;
  expect(image).toBeInstanceOf(PictureNode);
  expect(image).not.toBe(other);
  expect(image.source).toBe(other.source);
  expect(ellipse).toHaveBeenCalledTimes(1);
  expect(image.displayWidth).toBe(11.5);
  expect(image.matrix[2]).toBe(-5.75);
  expect(a.root.children[1]).toBe(a.body);
  a.body.translate(0, -3);
  show(a, 4);
  expect(a.root.children[0]).toBe(image);
  a.shadow.opacity(0);
  show(a, 4);
  expect(image.alpha).toBe(0);
  expect(other.alpha).toBe(255);
  show(a, 0);
  expect(a.root.children).toEqual([a.shadow, a.body]);
  expect(a.shadow.alpha).toBe(0);
});
