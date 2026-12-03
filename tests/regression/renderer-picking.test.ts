import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { Camera, Footprint, point, project, unproject } from '../../packages/engine/src/geometry';
import type { Town } from '../../packages/engine/src/town';
import { Terrain, Layer } from '../../packages/engine/src/world-types';
import { Road } from '../../packages/engine/src/road-network';
import {
  SceneNode,
  ShapeNode,
  AnimationNode,
  PictureNode,
  SvgPictureNode,
} from '../../packages/native-renderer/src/paint';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { paintFields } from '../../packages/native-renderer/src/terrain-painter';
import { WorldPicker } from '../../packages/native-renderer/src/world-picking';
import { batchScenery, registerScenery } from '../../packages/native-renderer/src/scenery-batches';
import { batchSprouts, crowdLayers } from '../../packages/native-renderer/src/sprout-batches';
import { crowdFrame } from '../../packages/native-renderer/src/sprout-crowd-picture';
import { Rings } from '../../packages/native-renderer/src/outline-rings';
import { SproutFigure } from '../../packages/native-renderer/src/sprout-figure';
import { keyPose, newPose } from '../../packages/native-renderer/src/sprout-skeleton';
import { Rect } from '../../packages/native-ui/src/types';
import { mistTones } from '../../packages/native-renderer/src/mist-bands';
import { registerPick } from '../../packages/native-renderer/src/world-pick-registry';
import { registerDepth, sortWorldObjects } from '../../packages/native-renderer/src/world-depth';
import { TreeBatch, TreeKind } from '../../packages/native-renderer/src/tree-painter';
import { paintWorldTree, stirWorldTree } from '../../packages/native-renderer/src/world-tree';
import { paintVolcano } from '../../packages/native-renderer/src/volcano-painter';
import { paintHvergelmir } from '../../packages/native-renderer/src/hvergelmir-painter';
import type { WorldObjectRef } from '../../packages/native-renderer/src/world-picking-types';
import type { Context } from '../../packages/native-ui/src';
import { nameplatePlace } from '../../apps/web/src/native/world-nameplate';

class Pixels {
  constructor(
    public data: Uint8ClampedArray,
    public width: number,
    public height: number,
  ) {}
}
class MemoryCanvas {
  pixels = new Uint8ClampedArray();
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return {
      putImageData: (p: Pixels) => (this.pixels = p.data.slice()),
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
function fixture(dpr = 1, liveSight = false) {
  const surface = new MemoryCanvas(320 * dpr, 240 * dpr);
  const canvas = new tvg.Canvas(surface as any, {
    width: surface.width,
    height: surface.height,
    enableDevicePixelRatio: false,
  });
  const s = new WorldRendererState(tvg),
    picker = new WorldPicker(s),
    roads: Road[] = [];
  let revealed = true,
    trees = 2,
    revision = 1n;
  const map = {
    width: () => 32,
    sights: () => [{ center: point(), radius: revealed ? 1000 : 0 }],
    inside: () => true,
    revealed: () => revealed,
    at: () => ({ trees }),
    giant: () => ({ center: () => point() }),
    dungeons: () => [{ discovered: true }],
    terrainAt: () => Terrain.Grass,
  };
  const town = {
    map: () => map,
    roadRevision: () => revision,
    roads: () => ({ roads: () => roads }),
    building: () => ({}),
    person: () => ({ health: 1, visibility: () => 1, position: point() }),
    creature: () => ({ health: 1, insideLair: false, position: point() }),
  } as unknown as Town;
  if (!liveSight) s.currentVisibility.sample = () => 255;
  s.view = new Camera(160, 120, 1);
  s.viewWidth = 320;
  s.viewHeight = 240;
  s.root.transform([dpr, 0, 0, 0, dpr, 0, 0, 0, 1]);
  canvas.add(s.scene());
  return {
    s,
    picker,
    town,
    roads,
    surface,
    reveal(value: boolean) {
      revealed = value;
      revision++;
    },
    trees(value: number) {
      trees = value;
    },
    add(
      body: SceneNode | ShapeNode | AnimationNode | SvgPictureNode | PictureNode,
      ref: WorldObjectRef,
      foot = unproject(50, 60),
      parts: readonly SceneNode[] = [body as SceneNode],
    ) {
      const root = new SceneNode().add(body);
      s.objects.add(root);
      registerPick(root, { ref, body: parts, foot, ellipse: { rx: 6, ry: 3 } });
      return root;
    },
    draw() {
      picker.beginFrame();
      const c = s.view;
      s.world.transform([c.zoom, 0, 160 - c.x * c.zoom, 0, c.zoom, 120 - c.y * c.zoom, 0, 0, 1]);
      s.scene();
      s.adapter.collect([s.root]);
      canvas.update().render();
      picker.presented(town, dpr);
    },
    dispose() {
      picker.invalidate();
      canvas.remove();
      s.dispose();
      canvas.destroy();
    },
  };
}
function rectangle(x: number, y: number, w: number, h: number) {
  return new ShapeNode().appendRect(x, y, w, h).fill(90, 130, 80);
}
it('asks for exact bounds only after a figure passes the screen envelope', () => {
  const v = fixture(2);
  const nativeBounds = vi.spyOn(v.s.adapter, 'renderedBounds');
  try {
    const body = new SceneNode().add(rectangle(-12, -16, 4, 16));
    const ref = { kind: 'person', id: 1 } as const;
    const root = v.add(body, ref).transform([-1, 0, 70, 0, 1, 60, 0, 0, 1]);
    registerPick(root, { ref, body: [body], foot: unproject(70, 60),
      bodyBox: { x: -18, y: -22, w: 36, h: 28 }, stand: { above: 10, below: 4, half: 4 } });
    v.draw();
    expect(nativeBounds).not.toHaveBeenCalledWith(body);
    expect(v.picker.pick(point(96, 50))).toBeNull();
    expect(nativeBounds).not.toHaveBeenCalledWith(body);
    expect(v.picker.pick(point(70, 50))).toBeNull();
    expect(nativeBounds).toHaveBeenCalledWith(body);
    expect(v.picker.pick(point(80, 50))?.geometry.bounds).toEqual({ x: 78, y: 44, w: 4, h: 16 });
    expect(v.picker.querySelection({ x: 79, y: 49, w: 2, h: 2 }).map(hit => hit.id)).toEqual([1]);
    expect(nativeBounds.mock.calls.filter(([node]) => node === body)).toHaveLength(1);
    root.translate(66, 60);
    v.draw();
    expect(v.picker.pick(point(80, 50))).toBeNull();
    expect(v.picker.pick(point(76, 50))?.id).toBe(1);
    v.draw();
    nativeBounds.mockClear();
    v.picker.beginFrame();
    root.translate(116, 60);
    v.s.scene();
    expect(v.picker.selectionGeometry(ref)).toBeNull();
    expect(nativeBounds).not.toHaveBeenCalledWith(body);
    v.draw();
    const prepared = v.picker.selectionGeometry(ref);
    expect(prepared?.bounds.x).toBe(124);
    v.picker.beginFrame();
    root.translate(160, 60);
    v.s.scene();
    expect(v.picker.selectionGeometry(ref)).toBe(prepared);
  } finally {
    nativeBounds.mockRestore();
    v.dispose();
  }
});
it('uses the prepared bounds of a mirrored monster card at device scale', () => {
  const dpr = 1.75, v = fixture(dpr);
  try {
    v.s.view = new Camera(156, 113, 1.25);
    const card = new PictureNode(new Uint8Array(8 * 12 * 4).fill(255), 8, 12).size(4, 6).translate(-2.5, -6.5);
    const body = new SceneNode().add(rectangle(-8, -12, 16, 12).opacity(0)).add(card).translate(1.5, -1.25);
    const ref = { kind: 'monster', id: 7 } as const;
    v.add(body, ref).transform([-1.2, 0, 132, 0, 0.95, 105, 0, 0, 1]);
    const nativeBounds = vi.spyOn(v.s.adapter, 'renderedBounds');
    v.draw();
    expect(nativeBounds).not.toHaveBeenCalledWith(body);
    const actual = v.picker.selectionGeometry(ref)!.bounds, expected = v.s.adapter.renderedBounds(body)!;
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(actual[key]).toBeCloseTo(expected[key] / dpr, 3);
    expect(v.picker.pick(point(actual.x + actual.w / 2, actual.y + actual.h / 2))?.key).toBe('monster:7');
  } finally {
    v.dispose();
  }
});
it.each([0.5, 1, 1.75])('keeps distant trees individually pickable inside a shared paint at DPR %s', (dpr) => {
  const v = fixture(dpr);
  try {
    const trees = [40, 85, 130].map((x, id) => {
      const art = rectangle(x, 40, 3, 20).appendRect(x + 12, 40, 3, 20);
      const tree = v.add(art, { kind: 'tree', id });
      tree.shaded({ tone: mistTones.veil, strength: mistTones.memory });
      registerScenery(tree, new Rect(x, 40, 15, 20));
      return tree;
    });
    const merged = batchScenery(trees, 0.45);
    expect(merged.length).toBe(1);
    expect(batchScenery(trees, 0.45)[0]).toBe(merged[0]);
    expect(batchScenery(trees, 1.4)).toEqual(trees);
    v.s.objects.children = merged;
    v.draw();
    expect(v.picker.pick(point(41, 50))?.id).toBe(0);
    expect(v.picker.pick(point(86, 50))?.id).toBe(1);
    expect(v.picker.pick(point(47, 50))).toBeNull();
    expect(v.picker.querySelection({ x: 46, y: 45, w: 4, h: 6 })).toEqual([]);
    expect(v.picker.querySelection({ x: 54, y: 45, w: 48, h: 6 }).map(hit => hit.id)).toEqual([1, 0]);
    expect(v.picker.selectionGeometry({ kind: 'tree', id: 2 })?.bounds.x).toBeCloseTo(130, 3);
    trees[1].shaded(undefined);
    expect(batchScenery(trees, 0.45)).toEqual(trees);
    trees[1].shaded(trees[0].shade).translate(1, 0);
    expect(batchScenery(trees, 0.45)).toEqual(trees);
  } finally {
    v.dispose();
  }
});
it.each([1, 2])('picks through transparent parts of overlapping crowd pictures at DPR %s', (dpr) => {
  const v = fixture(dpr);
  try {
    const people = [false, true].map((front, id) => {
      const r = new Rings();
      const rect = (x: number, y: number, w: number, h: number) =>
        r.corner(x,y).corner(x+w,y).corner(x+w,y+h).corner(x,y+h).close();
      if (front) { rect(-8,-10,4,10); rect(4,-10,4,3); }
      else rect(-9,-10,18,10);
      const ink = [200, 120, 60] as const, shape = new ShapeNode().fill(...ink).outline(r);
      const root = new SceneNode().add(shape).transform([front ? -1 : 1, 0, 60, 0, 1, 60, 0, 0, 1]);
      crowdFrame(root, String(id), [{ ink, rings: r }]);
      crowdLayers(root, [{ rank: 0, shape, rings: r }]);
      registerPick(root, { ref: { kind: 'person', id }, body: [root], foot: unproject(60,60) });
      return root;
    });
    const order = batchSprouts(people, 1, true);
    v.s.objects.children = order;
    v.draw();
    expect(v.picker.pick(point(66, 56))?.id).toBe(1);
    expect(v.picker.pick(point(54, 56))?.id).toBe(0);
    expect(v.picker.pick(point(54, 51))?.id).toBe(1);
    v.s.objects.children = batchSprouts([...people].reverse(), 1, true);
    expect(v.s.objects.children).toEqual([...order].reverse());
    v.draw();
    expect(v.picker.pick(point(66, 56))?.id).toBe(0);
  } finally {
    v.dispose();
  }
});
it('retains the native neighbours and fill when a fighter leaves a painter band', () => {
  const v = fixture();
  try {
    const [a, b, c] = [10, 20, 30].map(x => new ShapeNode().appendRect(x, 10, 8, 8).fill(220, 100, 30));
    const draw = (nodes: ShapeNode[]) => {
      v.s.objects.children = nodes;
      v.s.objects.bands = { count: 1, of: nodes.map(() => 0) };
      v.draw();
    };
    draw([a, b, c]);
    const adds = vi.spyOn(tvg.Scene.prototype, 'add'), removes = vi.spyOn(tvg.Scene.prototype, 'remove');
    const fill = vi.spyOn(tvg.Shape.prototype, 'fill');
    c.reset().appendRect(34, 10, 8, 8);
    draw([a, c]);
    expect(adds).not.toHaveBeenCalled();
    expect(removes).toHaveBeenCalledTimes(1);
    expect(fill).not.toHaveBeenCalled();
    const at = (12 * v.surface.width + 36) * 4;
    expect([...v.surface.pixels.subarray(at, at + 4)]).toEqual([220, 100, 30, 255]);
  } finally {
    vi.restoreAllMocks();
    v.dispose();
  }
});
it.each([0.5, 1.75])('picks each tree child and its own ground mark in a shared crowd path at DPR %s', (dpr) => {
  const v = fixture(dpr);
  try {
    const people = [45, 75, 105].map((x, id) => {
      const figure = new SproutFigure({ person: id, tree: 0 }, 'crowd');
      figure.pose(keyPose(newPose(), 'breathe-out'));
      figure.root.transform([id === 1 ? -1 : 1, 0, x, 0, 1, 60, 0, 0, 1]);
      registerPick(figure.root, {
        ref: { kind: 'person', id }, body: [figure.root], foot: unproject(x, 60),
        ellipse: { rx: 3, ry: 1.5 }, stand: { above: 13, below: 1.5, half: 4.5 },
      });
      return figure.root;
    });
    v.s.objects.children = batchSprouts(people, 1.4);
    expect(v.s.objects.children).toHaveLength(1);
    v.draw();
    for (const [id, x] of [45, 75, 105].entries()) {
      expect(v.picker.pick(point(x, 55))?.id).toBe(id);
      expect(v.picker.selectionGeometry({ kind: 'person', id })?.foot.x).toBeCloseTo(x);
    }
    expect(v.picker.pick(point(62, 55))).toBeNull();
    const markers = v.picker.groundSelection([{ kind: 'person', key: 'person:1', hover: true }], v.town);
    expect(markers[0]?.geometry.foot.x).toBeCloseTo(75);
  } finally {
    v.dispose();
  }
});
it('reuses stationary ground visibility across presents and notices edits to a sight or a tree', () => {
  const v = fixture();
  try {
    const map = v.town.map(), source = unproject(45, 50);
    const sight = { center: { ...source }, radius: 2 };
    const sights = [sight, { center: point(-40, -40), radius: 1 }];
    vi.spyOn(map, 'sights').mockReturnValue(sights);
    const reveal = vi.spyOn(map, 'revealed').mockImplementation(
      (foot) => sights.some(({ center, radius }) => Math.hypot(foot.x - center.x, foot.y - center.y) <= radius),
    );
    v.add(rectangle(40, 45, 10, 10), { kind: 'tree', id: 1, instanceIndex: 0 }, source);
    v.draw();
    expect(v.picker.pick(point(45, 50))?.id).toBe(1);
    v.draw();
    expect(reveal).toHaveBeenCalledTimes(1);
    sights.push({ center: point(40, 40), radius: 1 });
    v.draw();
    expect(reveal).toHaveBeenCalledTimes(1);
    v.trees(0);
    v.draw();
    expect(v.picker.pick(point(45, 50))).toBeNull();
    v.trees(1);
    sight.center.x += 10;
    const marker = { key: 'tree:1:0', kind: 'tree' as const, hover: true };
    expect(v.picker.groundSelection([marker], v.town)).toEqual([]);
    v.draw();
    expect(v.picker.pick(point(45, 50))).toBeNull();
    sight.radius = 20;
    v.draw();
    expect(v.picker.pick(point(45, 50))?.id).toBe(1);
    source.x += 100;
    v.draw();
    expect(v.picker.pick(point(45, 50))).toBeNull();
    sights.push({ center: { ...source }, radius: 1 });
    v.draw();
    expect(v.picker.pick(point(45, 50))?.id).toBe(1);
  } finally {
    v.dispose();
  }
});
it('keeps holes, depth and drag order where distant trees overlap', () => {
  const v = fixture();
  try {
    const trees = [40, 105, 43, 160].map((x, id) => {
      const art = rectangle(x, 40, 4, 25).appendRect(x + 14, 40, 4, 25).fill(80 + id * 20, 130, 80);
      const tree = v.add(art, { kind: 'tree', id, instanceIndex: 0 });
      tree.shaded({ tone: mistTones.veil, strength: mistTones.memory });
      registerScenery(tree, new Rect(x, 40, 18, 25));
      return tree;
    });
    v.draw();
    const pixels = v.surface.pixels.slice();
    const box = { x: 40, y: 45, w: 150, h: 5 };
    const ids = () => v.picker.querySelection(box).map((hit) => hit.id);
    expect(ids()).toEqual([3, 2, 1, 0]);
    v.s.objects.children = batchScenery(trees, 0.45);
    v.draw();
    expect(v.surface.pixels).toEqual(pixels);
    expect(v.picker.pick(point(44, 50))?.id).toBe(2);
    expect(v.picker.pick(point(55, 50))?.id).toBe(0);
    expect(v.picker.pick(point(51, 50))).toBeNull();
    expect(ids()).toEqual([3, 2, 1, 0]);
    const marker = { key: 'tree:2:0', kind: 'tree' as const, hover: true };
    expect(v.picker.groundSelection([marker], v.town)[0].key).toBe(marker.key);
    const removed = trees.slice();
    removed.splice(2, 1);
    v.s.objects.children = batchScenery(removed, 0.45);
    v.draw();
    expect(ids()).toEqual([3, 1, 0]);
    expect(v.picker.selectionGeometry({ kind: 'tree', id: 2, instanceIndex: 0 })).toBeNull();
  } finally {
    v.dispose();
  }
});
function animation(firstOpacity = 100) {
  const shape = (x: number) => ({
    ty: 'gr',
    it: [
      { ty: 'rc', p: { a: 0, k: [x, 30] }, s: { a: 0, k: [10, 20] }, r: { a: 0, k: 0 } },
      { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 },
      {
        ty: 'tr',
        p: { a: 0, k: [0, 0] },
        a: { a: 0, k: [0, 0] },
        s: { a: 0, k: [100, 100] },
        r: { a: 0, k: 0 },
        o: { a: 0, k: x === 20 ? firstOpacity : 100 },
      },
    ],
  });
  return new AnimationNode(
    JSON.stringify({
      v: '5.9.0',
      fr: 30,
      ip: 0,
      op: 2,
      w: 100,
      h: 100,
      layers: [
        {
          ty: 4,
          ind: 1,
          ip: 0,
          op: 2,
          st: 0,
          ks: {
            p: { a: 0, k: [0, 0] },
            a: { a: 0, k: [0, 0] },
            s: { a: 0, k: [100, 100] },
            r: { a: 0, k: 0 },
            o: { a: 0, k: 100 },
          },
          shapes: [shape(20), shape(60)],
        },
      ],
    }),
  );
}
it.each([1, 1.75])(
  'rejects disjoint Scene, SVG and Lottie gaps under mirrored ancestors at effective DPR %s',
  (dpr) => {
    const v = fixture(dpr);
    try {
      const scene = new SceneNode().add(rectangle(15, 20, 10, 20)).add(rectangle(55, 20, 10, 20));
      const svg = new SvgPictureNode(
        '<svg width="100" height="100" xmlns="http://www.w3.org/2000/svg"><path d="M15 20h10v20H15z M55 20h10v20H55z" fill="red"/></svg>',
      );
      for (const body of [scene, svg, animation()]) {
        v.s.objects.remove();
        const nested = new SceneNode().add(body).transform([-1, 0, 100, 0, 1, 20, 0, 0, 1]);
        v.add(nested, { kind: 'building', id: 1 });
        v.draw();
        expect(
          v.picker.pick(point(80, 50))?.id,
          `${body.type}: ${JSON.stringify(v.picker.selectionGeometry({ kind: 'building', id: 1 }))}`,
        ).toBe(1);
        expect(v.picker.pick(point(40, 50))?.id).toBe(1);
        expect(v.picker.pick(point(60, 50))).toBeNull();
        expect(v.picker.querySelection({ x: 57, y: 45, w: 5, h: 8 })).toEqual([]);
      }
    } finally {
      v.dispose();
    }
  },
);
it('keeps prepared Lottie leaf queries clipped and hidden without acquiring native references', () => {
  const v = fixture(1.75);
  const references = (paint: { ptr: number }) => {
    const module = (globalThis as any).__ThorVGModule;
    const count = module._tvg_paint_ref(paint.ptr) - 1;
    module._tvg_paint_unref(paint.ptr, 0);
    return count;
  };
  try {
    const body = animation(),
      nested = new SceneNode().add(body).transform([-1, 0, 100, 0, 1, 20, 0, 0, 1]);
    const parent = new SceneNode().add(nested).clip(rectangle(70, 35, 20, 30));
    v.add(parent, { kind: 'building', id: 1 });
    v.draw();
    expect(v.picker.pick(point(80, 50))?.id).toBe(1);
    expect(v.picker.pick(point(40, 50))).toBeNull();
    const native = v.s.adapter.sync(body),
      count = references(native);
    for (let i = 0; i < 40; i++) {
      body.frame(i % 2);
      v.draw();
      expect(references(native)).toBe(count);
    }
    v.s.objects.remove();
    const hidden = animation(0);
    v.add(new SceneNode().add(hidden).transform([-1, 0, 100, 0, 1, 20, 0, 0, 1]), {
      kind: 'building',
      id: 2,
    });
    v.draw();
    expect(v.picker.pick(point(80, 50))).toBeNull();
    expect(v.picker.pick(point(40, 50))?.id).toBe(2);
  } finally {
    v.dispose();
  }
});
it('queries exactly one physical pixel for fractional logical pointer positions', () => {
  const v = fixture(1.75);
  try {
    v.add(rectangle(0, 0, 100, 100), { kind: 'building', id: 1 });
    v.draw();
    const query = vi.spyOn(v.s.adapter, 'intersectsRendered');
    v.picker.pick(point(40.2, 45.3));
    expect(query).toHaveBeenCalled();
    expect(query.mock.calls[0][1]).toEqual({ x: 70, y: 79, w: 1, h: 1 });
  } finally {
    v.dispose();
  }
});
it.each([1, 1.75])('picks through the clear padding of a cached building at DPR %s', (dpr) => {
  const v = fixture(dpr);
  try {
    v.add(rectangle(24, 32, 24, 16), { kind: 'person', id: 11 });
    const rgba = new Uint8Array(6 * 4 * 4);
    for (let y = 1; y < 3; y++) rgba.fill(255, (y * 6 + 2) * 4, (y * 6 + 4) * 4);
    const picture = new PictureNode(rgba, 6, 4).size(24, 16).translate(24, 32);
    v.add(picture, { kind: 'building', id: 3 });
    v.draw();
    expect(v.picker.pick(point(35, 39))?.key).toBe('building:3');
    expect(v.picker.pick(point(26, 39))?.key).toBe('person:11');
    expect(v.picker.selectionGeometry({ kind: 'building', id: 3 })?.bounds).toEqual({ x: 24, y: 32, w: 24, h: 16 });
  } finally {
    v.dispose();
  }
});
it('honors clip contours, alpha-zero bodies and stroke-only holes', () => {
  const v = fixture();
  try {
    const clip = new ShapeNode().appendCircle(45, 45, 12).fill(255, 255, 255);
    const body = new SceneNode().add(rectangle(10, 10, 70, 70)).clip(clip);
    const root = v.add(body, { kind: 'building', id: 1 });
    v.draw();
    expect(v.picker.pick(point(45, 45))?.id).toBe(1);
    expect(v.picker.pick(point(15, 15))).toBeNull();
    root.opacity(0);
    v.draw();
    expect(v.picker.pick(point(45, 45))).toBeNull();
    root.opacity(255);
    body.remove();
    body.add(
      new ShapeNode().appendCircle(45, 45, 10).fill(0, 0, 0, 0).strokeWidth(2).strokeFill(255, 255, 255),
    );
    v.draw();
    expect(v.picker.pick(point(45, 45))).toBeNull();
    expect(v.picker.pick(point(54, 45))?.id).toBe(1);
  } finally {
    v.dispose();
  }
});
it('picks the actual frontmost object, not a kind priority or the nearest feet', () => {
  const v = fixture();
  try {
    const back = v.add(rectangle(30, 30, 40, 40), { kind: 'person', id: 8 });
    const front = v.add(rectangle(40, 35, 40, 40), { kind: 'tree', id: 4, instanceIndex: 1 });
    v.s.rows = [new SceneNode().add(front).add(back)];
    registerDepth(back, unproject(50, 60), 'person:8');
    registerDepth(front, unproject(50, 70), 'tree:4:1');
    sortWorldObjects(v.s);
    v.draw();
    expect(v.picker.pick(point(50, 50))).toMatchObject({ kind: 'tree', id: 4, instanceIndex: 1 });
    registerDepth(back, unproject(50, 80), 'person:8');
    sortWorldObjects(v.s);
    v.draw();
    expect(v.picker.pick(point(50, 50))).toMatchObject({ kind: 'person', id: 8 });
  } finally {
    v.dispose();
  }
});
it('rejects the empty padded rectangle beside a real small fir and preserves exact tree identity', () => {
  const v = fixture();
  try {
    const foot = unproject(100, 130),
      batch = new TreeBatch({ summer: 0, autumn: 0, snow: 0 } as any);
    batch.add({ kind: TreeKind.Fir, foot, size: 0.55, slender: 1, lean: 0, variant: 0 });
    const tree = new SceneNode();
    for (const shape of batch.finish(130)) tree.add(shape);
    v.add(rectangle(96, 82, 10, 51), { kind: 'building', id: 1 });
    v.add(tree, { kind: 'tree', id: 2, instanceIndex: 1 }, foot);
    v.draw();
    expect(v.picker.pick(point(100, 122))?.kind).toBe('tree');
    expect(v.picker.pick(point(105, 88))?.kind).toBe('building');
    // Inside the traced fir's bounds, in the sky beside its narrow crown.
    expect(v.picker.querySelection({ x: 104.5, y: 87.5, w: 1.5, h: 2 }).map((h) => h.kind)).toEqual(['building']);
    v.trees(1);
    v.draw();
    expect(v.picker.selectionGeometry({ kind: 'tree', id: 2, instanceIndex: 1 })).toBeNull();
  } finally {
    v.dispose();
  }
});
it('can select an actual construction stake before the first building wall appears', () => {
  const v = fixture();
  try {
    const footprint = new Footprint(point(3, 3), 0.5);
    v.s.view = new Camera(0, 96, 1);
    paintFields(v.s.farmland, {
      calendar: () => ({ season: 0 }),
      climate: () => ({ snow: 0 }) as any,
      fields: () => [],
      buildings: () => [{ id: 1, built: () => false, footprint: () => footprint }],
    });
    v.draw();
    const p = footprint.corners()[0],
      at = v.s.view.toScreen(project(p.x, p.y), 320, 240);
    expect(v.picker.pick(at)).toMatchObject({ kind: 'building', id: 1 });
    expect(v.picker.pick(v.s.view.toScreen(project(3, 3), 320, 240))).toBeNull();
  } finally {
    v.dispose();
  }
});
it('drops a discovered road and landmark from selection geometry as sight leaves them', () => {
  const v = fixture(1, true);
  try {
    v.s.fogged = true;
    v.s.mistLifted = false;
    v.s.currentVisibility.reset(32, 32);
    const eye = point(3, 3);
    v.s.currentVisibility.assign([{ center: eye, radius: 6 }]);
    const road = new Road(7, [], [point(2, 2), point(4, 4)], 1);
    v.roads.push(road);
    v.s.view = new Camera(0, 100, 1);
    v.add(new ShapeNode().appendRect(-5, 88, 10, 8).fill(140, 110, 110), { kind: 'landmark', id: 0 }, eye);
    v.draw();
    for (const ref of [{ kind: 'landmark', id: 0 }, { kind: 'road', id: 7 }] as const)
      expect(v.picker.selectionGeometry(ref)).not.toBeNull();
    v.s.currentVisibility.assign([{ center: point(22, 22), radius: 6 }]);
    v.draw();
    for (const ref of [{ kind: 'landmark', id: 0 }, { kind: 'road', id: 7 }] as const)
      expect(v.picker.selectionGeometry(ref)).toBeNull();
  } finally {
    v.dispose();
  }
});
it('uses the actual bent road stroke and does not select its empty enclosing rectangle', () => {
  const v = fixture();
  try {
    const road = new Road();
    Object.assign(road, { id: 1, line: [point(2, 2), point(4, 2), point(4, 4)], built: 1, paved: true });
    v.roads.push(road);
    v.s.view = new Camera(0, 100, 1);
    v.draw();
    const actual = v.picker.selectionGeometry({ kind: 'road', id: 1 })!.paths![0];
    const onRoad = actual[Math.floor(actual.length / 3)];
    expect(v.picker.pick(onRoad)?.kind).toBe('road');
    const center = v.s.view.toScreen(project(3, 3), 320, 240);
    expect(v.picker.pick(center)).toBeNull();
    expect(v.picker.querySelection({ x: center.x - 2, y: center.y - 2, w: 4, h: 4 })).toEqual([]);
    v.reveal(false);
    v.draw();
    expect(v.picker.selectionGeometry({ kind: 'road', id: 1 })).toBeNull();
  } finally {
    v.dispose();
  }
});
it('reprojects current road feedback without joining its hidden spans or requiring a new presented frame', () => {
  const v = fixture();
  try {
    const road = new Road();
    Object.assign(road, { id: 1, line: [point(2, 2), point(8, 2)], built: 1, paved: true });
    v.roads.push(road);
    v.town.map().revealed = (p) => p.x < 4 || p.x > 6;
    const previousView = new Camera(100, 100, 1);
    v.s.view = previousView;
    v.draw();
    const geometry = v.picker.selectionGeometry({ kind: 'road', id: 1 })!;
    expect(geometry.paths).toHaveLength(2);
    v.s.view = new Camera(120, 140, 2);
    const markers = v.picker.groundSelection(
      [{ key: 'road:1', kind: 'road', hover: false, geometry }],
      v.town,
    );
    expect(markers).toHaveLength(1);
    const current = markers[0].geometry.paths!;
    expect(current).toHaveLength(2);
    for (let i = 0; i < current.length; i++)
      for (let n = 0; n < current[i].length; n++) {
        const world = previousView.toWorld(geometry.paths![i][n], 320, 240),
          expected = v.s.view.toScreen(world, 320, 240),
          tile = unproject(world.x, world.y);
        expect(current[i][n].x).toBeCloseTo(expected.x, 3);
        expect(current[i][n].y).toBeCloseTo(expected.y, 3);
        expect(tile.x < 4 || tile.x > 6).toBe(true);
      }
    expect(v.picker.selectionGeometry({ kind: 'road', id: 1 })).toBe(geometry);
    v.picker.invalidate();
    const restored = v.picker.groundSelection([{ key: 'road:1', kind: 'road', hover: false }], v.town);
    expect(restored[0].geometry.paths).toEqual(current);
    expect(v.picker.selectionGeometry({ kind: 'road', id: 1 })).toBeNull();
  } finally {
    v.dispose();
  }
});
it('publishes frame snapshots only after rendering and clears native/index references on invalidation', () => {
  const v = fixture();
  try {
    const root = v.add(rectangle(40, 40, 20, 20), { kind: 'building', id: 1 });
    expect(v.picker.pick(point(50, 50))).toBeNull();
    v.draw();
    const old = structuredClone(v.picker.selectionGeometry({ kind: 'building', id: 1 }));
    v.picker.beginFrame();
    root.translate(30, 0);
    v.s.scene();
    expect(v.picker.pick(point(50, 50))).toBeNull();
    expect(v.picker.selectionGeometry({ kind: 'building', id: 1 })).toEqual(old);
    v.draw();
    expect(v.picker.pick(point(80, 50))?.id).toBe(1);
    const count = v.s.adapter.retainedPaintCount;
    for (let n = 0; n < 30; n++) {
      v.picker.invalidate();
      v.draw();
      expect(v.s.adapter.retainedPaintCount).toBe(count);
    }
    v.s.objects.remove();
    v.draw();
    expect(v.picker.pick(point(80, 50))).toBeNull();
    expect(v.picker.selectionGeometry({ kind: 'building', id: 1 })).toBeNull();
    expect(v.s.adapter.retainedPaintCount).toBeLessThan(count);
  } finally {
    v.dispose();
  }
});
it('targets the World Tree on its great branch and not the air beside it, while unrevealed volcano and spring stay uninspectable', () => {
  const v = fixture();
  try {
    const tree = new SceneNode();
    const parts = paintWorldTree(tree, point(), { leaf: true, sprays: 4 });
    v.s.view = new Camera(0, -200, 0.4);
    v.add(tree, { kind: 'landmark', id: 0 }, point(), parts.solid);
    v.reveal(false);
    v.draw();
    const geometry = v.picker.selectionGeometry({ kind: 'landmark', id: 0 })!;
    expect(geometry.bounds.y).toBeLessThan(geometry.foot.y - 130);
    // The limb rising out of the sea and its arc to the right can be pointed at; the open sea to its left cannot.
    const screen = (x: number, y: number) => point(160 + x * 0.4, 120 + (y + 200) * 0.4);
    expect(v.picker.pick(screen(20, -100))?.kind).toBe('landmark');
    expect(v.picker.pick(screen(220, -215))?.kind).toBe('landmark');
    expect(v.picker.pick(screen(-330, -420))).toBeNull();
    // With Odin behind it the whole branch is a see-through silhouette that cannot be pointed at.
    stirWorldTree(parts, 0, 0, true, v.s.view, 320, 240, true);
    v.draw();
    expect(v.picker.pick(screen(20, -100))).toBeNull();
    expect(v.picker.pick(screen(220, -215))).toBeNull();
    stirWorldTree(parts, 0, 1, true, v.s.view, 320, 240, false);
    v.draw();
    expect(v.picker.pick(screen(20, -100))?.kind).toBe('landmark');
    const volcano = new SceneNode();
    paintVolcano(volcano, point(), 5);
    v.add(volcano, { kind: 'landmark', id: 1 }, point());
    v.draw();
    expect(v.picker.selectionGeometry({ kind: 'landmark', id: 1 })).toBeNull();
    v.reveal(true);
    v.draw();
    expect(v.picker.selectionGeometry({ kind: 'landmark', id: 1 })).not.toBeNull();
    v.s.objects.remove();
    const spring = new SceneNode();
    paintHvergelmir(spring, {
      hvergelmir: () => point(),
      seed: () => 5,
      value: (layer: Layer, p: { x: number; y: number }) =>
        layer === Layer.Land ? 1 : 0.2 + Math.hypot(p.x, p.y) * 0.05,
    } as any);
    v.s.view = new Camera(0, 0, 1);
    v.add(spring, { kind: 'landmark', id: 2 }, point());
    v.reveal(false);
    v.draw();
    expect(v.picker.selectionGeometry({ kind: 'landmark', id: 2 })).toBeNull();
    v.reveal(true);
    v.draw();
    expect(v.picker.selectionGeometry({ kind: 'landmark', id: 2 })).not.toBeNull();
  } finally {
    v.dispose();
  }
});
it('keeps a unit nameplate still through its poses and moves it only with the feet', () => {
  const v = fixture(),
    context = { textWidth: () => 48 } as unknown as Context,
    ref = { kind: 'person', id: 3 } as const;
  try {
    let root: SceneNode | undefined;
    const plate = (body: ShapeNode, foot: { x: number; y: number }) => {
      if (root) v.s.objects.remove(root);
      root = new SceneNode().add(body);
      v.s.objects.add(root);
      registerPick(root, {
        ref,
        body: [body],
        foot: unproject(foot.x, foot.y),
        stand: { above: 31, below: 2.6, half: 6 },
      });
      v.draw();
      return nameplatePlace(context, 'Askr', v.picker.selectionGeometry(ref)!, 320, 240).bounds;
    };
    // At rest, then mid-swing with the axe raised high and out to one side.
    const rest = plate(rectangle(44, 36, 12, 24), { x: 50, y: 60 }),
      swing = plate(rectangle(42, 20, 34, 42), { x: 50, y: 60 }),
      walked = plate(rectangle(84, 56, 12, 24), { x: 90, y: 80 });
    expect({ ...rest }).toEqual({ x: 20, y: 69.6, w: 60, h: 14 });
    expect(swing).toEqual(rest);
    expect({ ...walked }).toEqual({ x: 60, y: 89.6, w: 60, h: 14 });
  } finally {
    v.dispose();
  }
});
