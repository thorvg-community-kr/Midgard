import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { Person, Monster, Calling, Role, Race, Activity } from '../../packages/engine/src/person';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { odinPast } from '../../packages/engine/src/odin-identity';
import { Camera, Footprint, point, project, type Point } from '../../packages/engine/src/geometry';
import { Climate } from '../../packages/engine/src/climate';
import { Traffic } from '../../packages/engine/src/traffic';
import { Town } from '../../packages/engine/src/town';
import { WorldMap } from '../../packages/engine/src/world-map';
import { PictureNode, SceneNode, ShapeNode, StaticShapeLayer } from '../../packages/native-renderer/src/paint';
import { MistField, mistRules } from '../../packages/native-renderer/src/mist-bands';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { fitToView } from '../../packages/native-renderer/src/world-ground';
import { updateVision } from '../../packages/native-renderer/src/world-vision';
import { drift } from '../../packages/native-renderer/src/world-weather';
import { cullTrees } from '../../packages/native-renderer/src/world-trees';
import { moveAgents } from '../../packages/native-renderer/src/world-people';
import { registerDepth, sortWorldObjects, viewRect } from '../../packages/native-renderer/src/world-depth';
import { WebCanvasAdapter } from '../../packages/native-renderer/src/webcanvas-adapter';
import { Rect } from '../../packages/native-ui/src/types';

let tvg: ThorVGNamespace;
beforeAll(async () => {
  vi.stubGlobal('OffscreenCanvas', class {});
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
const actor = (at = point(6, 6)) => {
  const odin = new Person(0, 'Odin', Role.Resident, Calling.Settler, Race.God, 137, at);
  odin.past = odinPast;
  return odin;
};
/** A renderer state with a camera on tile (6, 6) and a town holding the given people. */
function world(people: Person[], sight: (p: { x: number; y: number }) => number = () => 255) {
  const s = new WorldRendererState(tvg);
  s.rows = Array.from({ length: 64 }, () => new SceneNode());
  s.currentVisibility.sample = sight;
  const centre = project(6, 6);
  s.view = new Camera(centre.x, centre.y, 1);
  s.viewWidth = 800;
  s.viewHeight = 600;
  const town = {
    people: () => people,
    person: () => null,
    buildings: () => [],
    building: () => null,
    monsters: () => [],
    wildlife: () => [],
    hits: () => [],
    treeEvents: () => [],
    devotionEvents: () => [],
    creatureTarget: () => null,
    animalAsleep: () => false,
    clock: () => 0.2,
    map: () => ({ giant: () => null, volcano: () => null, dungeons: () => [], width: () => 40, inside: () => false }),
  } as unknown as Town;
  return { s, town, draw: () => (moveAgents(s, town, new Traffic(5), 0.2, []), sortWorldObjects(s)) };
}

describe('the native tree holds only what shows', () => {
  it('keeps neighbouring paints attached when an effect appears or disappears', () => {
    const adapter = new WebCanvasAdapter(tvg), scene = new SceneNode();
    const leaves = Array.from({ length: 4 }, () => new ShapeNode().appendRect(0, 0, 3, 3));
    scene.children = leaves.slice(0, 3);
    adapter.sync(scene);
    const add = vi.spyOn(tvg.Scene.prototype, 'add'), remove = vi.spyOn(tvg.Scene.prototype, 'remove');
    try {
      scene.add(leaves[3]);
      adapter.sync(scene);
      expect(add).toHaveBeenCalledTimes(1);
      expect(remove).not.toHaveBeenCalled();
      add.mockClear();
      leaves[1].opacity(0);
      adapter.sync(scene);
      expect(add).not.toHaveBeenCalled();
      expect(remove).toHaveBeenCalledTimes(1);
    } finally {
      add.mockRestore();
      remove.mockRestore();
      adapter.dispose();
    }
  });
  it('inserts a fighter at a depth boundary without reattaching the rank behind it', () => {
    const adapter = new WebCanvasAdapter(tvg), scene = new SceneNode(), accessor = new tvg.Accessor();
    const [back, one, two, three, arrival] = Array.from({ length: 5 }, () => new ShapeNode().appendRect(0, 0, 3, 3));
    [back, one, two, three, arrival].forEach((paint, i) => { adapter.sync(paint).id = i + 1; });
    const drawOrder = () => {
      const ids: number[] = [];
      accessor.set(adapter.sync(scene), paint => {
        if (paint instanceof tvg.Shape) ids.push(paint.id);
        return true;
      });
      return ids;
    };
    scene.children = [back, one, two, three];
    scene.bands = { count: 2, of: [0, 1, 1, 1] };
    adapter.sync(scene);
    const add = vi.spyOn(tvg.Scene.prototype, 'add'), remove = vi.spyOn(tvg.Scene.prototype, 'remove');
    try {
      scene.children = [back, arrival, one, two, three];
      scene.bands = { count: 2, of: [0, 1, 1, 1, 1] };
      expect(drawOrder()).toEqual([1, 5, 2, 3, 4]);
      expect(add).toHaveBeenCalledTimes(1);
      expect(remove).not.toHaveBeenCalled();
      scene.children = [three, two, arrival, back, one];
      scene.bands = { count: 3, of: [0, 0, 1, 2, 2] };
      expect(drawOrder()).toEqual([4, 3, 5, 1, 2]);
    } finally {
      add.mockRestore();
      remove.mockRestore();
      accessor.dispose();
      adapter.dispose();
    }
  });
  it('can replace the art of a hidden figure across a native resource sweep', () => {
    const adapter = new WebCanvasAdapter(tvg), figure = new SceneNode();
    const root = new SceneNode().add(figure.add(new ShapeNode().appendRect(0, 0, 4, 4)));
    try {
      adapter.sync(root);
      figure.opacity(0);
      adapter.sync(root);
      figure.children = [new ShapeNode().appendRect(2, 2, 8, 8)];
      adapter.collect([root]);
      figure.opacity(255);
      adapter.sync(root);
      expect(adapter.retainedPaintCount).toBe(3);
    } finally {
      adapter.dispose();
    }
  });
  it('leaves a fully transparent child out until it shows, then attaches it', () => {
    const adapter = new WebCanvasAdapter(tvg),
      root = new SceneNode(),
      shown = new ShapeNode().appendRect(0, 0, 4, 4).fill(1, 2, 3),
      tool = new SceneNode().add(new ShapeNode().appendRect(0, 0, 2, 2).fill(4, 5, 6));
    root.add(shown).add(tool);
    tool.opacity(0);
    try {
      adapter.sync(root);
      // The scene and its one visible shape: the hidden tool and its blade were never built.
      expect(adapter.retainedPaintCount).toBe(2);
      tool.opacity(255);
      adapter.sync(root);
      expect(adapter.retainedPaintCount).toBe(4);
      tool.opacity(0);
      adapter.sync(root);
      adapter.collect([root]);
      // Still part of the scene tree, so it is kept ready for the next time it shows.
      expect(adapter.retainedPaintCount).toBe(4);
    } finally {
      adapter.dispose();
    }
  });
  it('sends a change made deep in the tree, and does not visit what did not change', () => {
    const adapter = new WebCanvasAdapter(tvg),
      deep = new ShapeNode().appendRect(0, 0, 4, 4).fill(1, 2, 3),
      still = new ShapeNode().appendRect(10, 0, 4, 4).fill(4, 5, 6),
      hidden = new ShapeNode().appendRect(20, 0, 4, 4).fill(7, 7, 7).opacity(0),
      root = new SceneNode()
        .add(new SceneNode().add(new SceneNode().add(deep)))
        .add(new SceneNode().add(still))
        .add(new SceneNode().add(hidden));
    adapter.sync(root);
    const fill = vi.spyOn(tvg.Shape.prototype, 'fill'),
      sync = vi.spyOn(adapter, 'sync');
    try {
      deep.fill(9, 8, 7);
      adapter.sync(root);
      expect(fill.mock.calls).toEqual([[9, 8, 7, 255]]);
      expect(sync.mock.calls.some(([node]) => node === still)).toBe(false);
      // Shown again under a scene that was not visited since: it is drawn.
      const count = adapter.retainedPaintCount;
      hidden.opacity(255);
      adapter.sync(root);
      expect(adapter.retainedPaintCount).toBe(count + 1);
      expect(fill.mock.calls.at(-1)).toEqual([7, 7, 7, 255]);
    } finally {
      fill.mockRestore();
      sync.mockRestore();
      adapter.dispose();
    }
  });
  it('moves a group in one native transform and keeps simultaneous changes in its children', () => {
    const adapter = new WebCanvasAdapter(tvg),
      coat = new ShapeNode().appendRect(0, 0, 4, 4).fill(120, 90, 60),
      hand = new ShapeNode().appendRect(4, 1, 1, 1).fill(90, 80, 70),
      body = new SceneNode().add(coat).add(hand),
      root = new SceneNode().add(body);
    adapter.sync(root);
    const sync = vi.spyOn(adapter, 'sync'), fill = vi.spyOn(tvg.Shape.prototype, 'fill');
    try {
      body.translate(6, 2);
      adapter.sync(root);
      expect(sync.mock.calls.map(([node]) => node)).toEqual([root, body]);
      sync.mockClear();
      body.translate(7, 2);
      hand.fill(30, 20, 10);
      adapter.sync(root);
      expect(sync.mock.calls.map(([node]) => node)).toEqual([root, body, hand]);
      expect(fill.mock.calls).toEqual([[30, 20, 10, 255]]);
      root.shaded({ tone: [0, 0, 0], strength: 255 });
      adapter.sync(root);
      expect(fill.mock.calls.slice(-2)).toEqual([[0, 0, 0, 255], [0, 0, 0, 255]]);
    } finally {
      fill.mockRestore();
      sync.mockRestore();
      adapter.dispose();
    }
  });
  it('reuses static shapes across frames and applies their new parent shade when moved', () => {
    const adapter = new WebCanvasAdapter(tvg),
      fixed = new ShapeNode().appendRect(0, 0, 4, 4).fill(200, 100, 50),
      layer = new StaticShapeLayer([fixed]),
      moving = new ShapeNode().appendRect(5, 0, 2, 2).fill(1, 2, 3),
      root = new SceneNode().add(layer).add(new SceneNode().add(moving)),
      shadow = new SceneNode().shaded({ tone: [0, 0, 0], strength: 127.5 }),
      sync = vi.spyOn(adapter, 'sync'),
      fill = vi.spyOn(tvg.Shape.prototype, 'fill');
    try {
      const nativeLayer = adapter.sync(layer);
      adapter.sync(root);
      sync.mockClear();
      fill.mockClear();
      moving.fill(50, 60, 70);
      adapter.sync(root);
      expect(sync.mock.calls.some(([node]) => node === fixed)).toBe(false);
      expect(fill.mock.calls).toEqual([[50, 60, 70, 255]]);

      root.remove(layer);
      shadow.add(layer);
      adapter.sync(shadow);
      expect(fill).toHaveBeenLastCalledWith(100, 50, 25, 255);
      shadow.remove(layer);
      root.add(layer);
      adapter.sync(root);
      expect(fill).toHaveBeenLastCalledWith(200, 100, 50, 255);
      expect(adapter.sync(layer)).toBe(nativeLayer);
    } finally {
      sync.mockRestore();
      fill.mockRestore();
      adapter.dispose();
    }
  });
  it('sends a shape its style once, not again each time it only moves or fades', () => {
    const adapter = new WebCanvasAdapter(tvg),
      shape = new ShapeNode().appendRect(0, 0, 4, 4).fill(1, 2, 3).strokeFill(9, 9, 9).strokeWidth(1),
      fill = vi.spyOn(tvg.Shape.prototype, 'fill'),
      stroke = vi.spyOn(tvg.Shape.prototype, 'stroke');
    try {
      adapter.sync(shape);
      const fills = fill.mock.calls.length,
        strokes = stroke.mock.calls.length;
      expect(fills).toBeGreaterThan(0);
      shape.translate(5, 5).opacity(120);
      adapter.sync(shape);
      expect(fill.mock.calls.length).toBe(fills);
      expect(stroke.mock.calls.length).toBe(strokes);
      shape.fill(7, 8, 9);
      adapter.sync(shape);
      expect(fill.mock.calls.length).toBe(fills + 1);
    } finally {
      fill.mockRestore();
      stroke.mockRestore();
      adapter.dispose();
    }
  });
});

describe('a shaded scene', () => {
  it('sends its shapes dimmed toward the tone, and plain again once the shade is lifted', () => {
    const adapter = new WebCanvasAdapter(tvg),
      shape = new ShapeNode().appendRect(0, 0, 4, 4).fill(200, 100, 50),
      root = new SceneNode().add(new SceneNode().add(shape)),
      fill = vi.spyOn(tvg.Shape.prototype, 'fill');
    try {
      adapter.sync(root);
      expect(fill.mock.calls.at(-1)).toEqual([200, 100, 50, 255]);
      // Half way to black.
      root.shaded({ tone: [0, 0, 0], strength: 127.5 });
      adapter.sync(root);
      expect(fill.mock.calls.at(-1)).toEqual([100, 50, 25, 255]);
      const sent = fill.mock.calls.length;
      adapter.sync(root);
      expect(fill.mock.calls.length).toBe(sent);
      root.shaded();
      adapter.sync(root);
      expect(fill.mock.calls.at(-1)).toEqual([200, 100, 50, 255]);
    } finally {
      fill.mockRestore();
      adapter.dispose();
    }
  });
  it('lays mist on the ground: one gradient down a shape, dark from the foot down and lighter above the rise', () => {
    const adapter = new WebCanvasAdapter(tvg),
      // A trunk from y 0 down to its foot at y 100.
      shape = new ShapeNode().appendRect(0, 0, 4, 100).fill(200, 100, 50),
      root = new SceneNode().add(shape),
      stops = vi.spyOn(tvg.LinearGradient.prototype, 'addStop');
    try {
      root.shaded({ tone: [0, 0, 0], strength: 255, rise: { foot: 100, height: 60, top: 127.5 } });
      adapter.sync(root);
      const sent = stops.mock.calls.map(([offset, color]) => [offset, ...color]);
      // From the top of the rise, y 40, half way to black, down to the foot, black.
      expect(sent[0]).toEqual([0, 100, 50, 25, 255]);
      expect(sent.at(-1)).toEqual([1, 0, 0, 0, 255]);
      expect(sent.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < sent.length; i++) expect(sent[i][1]).toBeLessThan(sent[i - 1][1]);
    } finally {
      stops.mockRestore();
      adapter.dispose();
    }
  });
});

describe('people outside the picture', () => {
  it('keeps the place of someone off screen without posing or attaching them', () => {
    const far = actor(point(90, 90)),
      { s, draw } = world([far]);
    far.activity = Activity.Fighting;
    far.ready = 1;
    draw();
    const figure = s.figures.get(far.id)!,
      at = project(far.position.x, far.position.y);
    expect(figure.paint.alpha).toBe(0);
    expect([figure.paint.matrix[2], figure.paint.matrix[5]]).toEqual([Math.fround(at.x), Math.fround(at.y)]);
    expect(s.objects.children).not.toContain(figure.paint);
    // They walk into view: drawn and posed again, at the new place.
    far.position = point(6, 6);
    draw();
    expect(figure.paint.alpha).toBe(255);
    expect(s.objects.children).toContain(figure.paint);
  });
  it('treats someone hidden by fog the same way, and brings them back when seen', () => {
    let seen = false;
    const p = actor(),
      { s, draw } = world([p], () => (seen ? 255 : 0));
    draw();
    const figure = s.figures.get(p.id)!;
    expect(figure.paint.alpha).toBe(0);
    expect(s.objects.children).not.toContain(figure.paint);
    p.position = point(6.5, 6);
    draw();
    expect(figure.paint.matrix[2]).toBe(Math.fround(project(6.5, 6).x));
    seen = true;
    draw();
    expect(figure.paint.alpha).toBe(255);
    expect(s.objects.children).toContain(figure.paint);
  });
  it('culls nobody while no camera has been set', () => {
    const far = actor(point(90, 90)),
      { s, draw } = world([far]);
    s.viewWidth = s.viewHeight = 0;
    draw();
    expect(s.figures.get(far.id)!.paint.alpha).toBe(255);
    expect(s.objects.children).toContain(s.figures.get(far.id)!.paint);
  });
});

describe('monsters and tree children outside the picture', () => {
  /** A town of one monster of a cave and one tree child, the camera on tile (6, 6). */
  function crowd(at: { monster: Point; child: Point }) {
    const beast = new Monster(1, 0, { ...at.monster }),
      child = new Person(2, 'Tree child', Role.Resident, Calling.Settler, Race.TreeBorn, 7, { ...at.child }),
      { s, town } = world([child]);
    Object.assign(town, {
      monsters: () => [beast],
      creature: () => beast,
      combatEvents: () => [],
      folk: [child],
      band: { has: () => false },
      walkingSpeed: () => 1,
      map: () => ({ giant: () => null, volcano: () => null, dungeons: () => [{ kind: DungeonKind.Cave }], seed: () => 5, width: () => 64, inside: () => false }),
      world: { dungeons: () => [{ kind: DungeonKind.Cave }] },
    });
    return { s, beast, child, draw: () => (moveAgents(s, town, new Traffic(5), 0.2, []), sortWorldObjects(s)) };
  }
  it('poses, places and sorts nothing off screen, and both are drawn where they stand once they come into view', () => {
    const { s, beast, child, draw } = crowd({ monster: point(90, 90), child: point(91, 90) });
    draw();
    const monster = s.beasts.get(beast.id)!,
      sprout = s.sprouts.get(child.id)!;
    // Switched off and never placed: no transform was computed and the native tree never sees them.
    expect(monster.paint.alpha).toBe(0);
    expect(monster.paint.matrix[2]).toBe(0);
    expect(monster.row).toBe(-1);
    expect(sprout.paint.alpha).toBe(0);
    expect(sprout.row).toBe(-1);
    expect(s.objects.children).toHaveLength(0);
    const adapter = new WebCanvasAdapter(tvg);
    try {
      adapter.sync(s.objects);
      expect(adapter.retainedPaintCount).toBe(1);
      // They walk into view: placed at their feet now, drawn and sorted.
      beast.position = point(6, 6.5);
      child.position = point(6.5, 6);
      draw();
      const foot = project(6, 6.5),
        feet = project(6.5, 6);
      expect(monster.paint.alpha).toBe(255);
      expect([monster.paint.matrix[2], monster.paint.matrix[5]]).toEqual([Math.fround(foot.x), Math.fround(foot.y)]);
      expect(sprout.paint.alpha).toBe(255);
      expect(sprout.paint.matrix[2]).toBe(Math.fround(feet.x));
      expect(Math.abs(sprout.paint.matrix[5] - feet.y)).toBeLessThan(2);
      expect(s.objects.children).toContain(monster.paint);
      expect(s.objects.children).toContain(sprout.paint);
      adapter.sync(s.objects);
      expect(adapter.retainedPaintCount).toBeGreaterThan(20);
    } finally {
      adapter.dispose();
    }
  });
  it('culls a monster by the box it is drawn in, not by a box made for a whole building', () => {
    // Its foot two tiles past the right edge at the closest zoom: nothing of it can reach the screen.
    const { s, beast, draw } = crowd({ monster: point(6, 6), child: point(90, 90) });
    s.view = new Camera(s.view.x, s.view.y, 12);
    const edge = s.view.x + s.viewWidth / 2 / 12;
    beast.position = point(6 + (edge - s.view.x + 64) / 64, 6 - (edge - s.view.x + 64) / 64);
    draw();
    expect(s.beasts.get(beast.id)!.paint.alpha).toBe(0);
    // Half a tile inside the edge it is drawn.
    beast.position = point(6 + (edge - s.view.x - 16) / 64, 6 - (edge - s.view.x - 16) / 64);
    draw();
    expect(s.beasts.get(beast.id)!.paint.alpha).toBe(255);
    expect(s.objects.children).toContain(s.beasts.get(beast.id)!.paint);
  });
});

it('keeps the ground mist and its daylight mask over the same tiles through zoom and travel', () => {
  const state = new WorldRendererState(tvg), town = new Town(WorldMap.generate(5, 64, 64));
  state.mistLifted = false;
  state.viewWidth = 1280;
  state.viewHeight = 720;
  try {
    const views = [[51, 45, 1.4, 1], [51, 45, 0.68, 2], [56, 61, 0.31, 2], [56, 61, 1.4, 1]];
    for (const [second, [x, y, zoom, cell]] of views.entries()) {
      const at = project(x, y);
      state.view = new Camera(at.x, at.y, zoom);
      fitToView(state);
      updateVision(state, town, second);
      const frame = state.mistField!.frame();
      expect(frame.cell).toBe(cell);
      for (const picture of [state.mistPicture!, state.warmPicture]) {
        const [stepX, , left, , stepY, top] = picture.matrix;
        expect([stepX, stepY]).toEqual([cell, cell]);
        // The center of the first pixel is the first tile sample returned by the field.
        expect([left + stepX / 2, top + stepY / 2]).toEqual([frame.x, frame.y]);
      }
    }
  } finally {
    state.dispose();
  }
});

it('prepares cloud puffs within reach of the camera and restores their pose when the camera returns', () => {
  const state = new WorldRendererState(tvg), climate = new Climate();
  state.viewWidth = 390;
  state.viewHeight = 844;
  state.shownShade = 0;
  drift(state, climate, 0);
  expect(state.cloudShapes).toHaveLength(0);
  state.shownShade = 1;
  const sources = new Set<PictureNode>();
  function visiblePuffs(x: number, y: number, zoom: number, time: number) {
    state.view = new Camera(x, y, zoom);
    drift(state, climate, time);
    const view = viewRect(state), bounds: Rect[] = [];
    for (const cloud of state.cloudShapes.filter(node => node.alpha)) {
      for (const puff of (cloud.children[0] as SceneNode).children as PictureNode[]) {
        if (!puff.alpha) continue;
        sources.add(puff.source!);
        const box = new Rect(cloud.matrix[2] + puff.matrix[2], cloud.matrix[5] + cloud.matrix[4] * puff.matrix[5],
          puff.displayWidth! * puff.matrix[0], puff.displayHeight! * cloud.matrix[4] * puff.matrix[4]),
          overlap = box.intersect(view);
        expect(overlap.w).toBeGreaterThan(0);
        expect(overlap.h).toBeGreaterThan(0);
        bounds.push(box);
      }
    }
    return bounds;
  }
  try {
    const wide = visiblePuffs(0, 0, 0.65, 17), first = visiblePuffs(0, 0, 1.4, 17);
    const view = viewRect(state);
    expect(first).toEqual(wide.filter(box => {
      const overlap = box.intersect(view);
      return overlap.w > 0 && overlap.h > 0;
    }));
    expect(first.length).toBeGreaterThan(0);
    visiblePuffs(-1050, -240, 1.8, 19);
    visiblePuffs(1700, 3000, 0.45, 37);
    expect(visiblePuffs(0, 0, 1.4, 17)).toEqual(first);
    expect([...sources]).toEqual([expect.any(PictureNode)]);
  } finally {
    state.dispose();
  }
});

it('draws the whole map with no fog of war: what stands far from every sight is plain and in sight', () => {
  const state = new WorldRendererState(tvg),
    town = new Town(WorldMap.generate(5, 64, 64)),
    far = point(50, 50),
    at = project(far.x, far.y);
  state.viewWidth = 1280;
  state.viewHeight = 720;
  state.view = new Camera(at.x, at.y, 1);
  try {
    const tree = new SceneNode().add(new ShapeNode().appendRect(at.x - 6, at.y - 30, 12, 30).fill(20, 90, 40));
    registerDepth(tree, far, 'tree:far', new Rect(at.x - 8, at.y - 32, 16, 34));
    state.rowTrees = [new SceneNode().add(tree)];
    updateVision(state, town);
    sortWorldObjects(state);
    expect(state.currentVisibility.sample(far)).toBe(255);
    expect(state.objects.children).toContain(tree);
    expect(tree.shade).toBeUndefined();
    expect(state.mist.alpha).toBe(0);
  } finally {
    state.dispose();
  }
});
it('masks cloud shadows with the drawn mist through zoom and fog changes', () => {
  const state = new WorldRendererState(tvg),
    town = new Town(WorldMap.generate(5, 64, 64)),
    at = project(51, 45);
  state.mistLifted = false;
  state.viewWidth = 1280;
  state.viewHeight = 720;
  try {
    state.view = new Camera(at.x, at.y, 1.2);
    fitToView(state);
    updateVision(state, town, 1);
    const mask = state.clouds.masking;
    expect(mask?.method).toBe('inverseAlpha');
    expect(mask?.paint).toBeInstanceOf(SceneNode);
    const layer = mask!.paint as SceneNode, picture = layer.children[0] as PictureNode;
    expect(layer.alpha).toBe(255);
    expect(layer.matrix).toEqual(state.mist.matrix);
    const version = picture.dataVersion;

    state.view = new Camera(at.x + 50, at.y, 0.45);
    fitToView(state);
    updateVision(state, town, 2);
    expect(state.clouds.masking?.paint).toBe(layer);
    expect(picture.source).toBe(state.mistPicture);
    expect(picture.dataVersion).toBeGreaterThan(version);
    expect(picture.matrix).toEqual(state.mistPicture!.matrix);

    state.mistLifted = true;
    updateVision(state, town, 3);
    expect(layer.alpha).toBe(0);
    state.mistLifted = false;
    updateVision(state, town, 4);
    expect(layer.alpha).toBe(255);
  } finally {
    state.dispose();
  }
});

it.each([1.4, 0.45])('keeps scenery ready just outside the screen at zoom %s', (zoom) => {
  const { s } = world([]);
  s.view = new Camera(0, 0, zoom);
  s.rowTrees = [new SceneNode(), new SceneNode()];
  const right = s.viewWidth / 2;
  s.treeBounds = [
    new Rect((right + 32) / zoom, 0, 20, 30),
    new Rect((right + 96) / zoom, 0, 20, 30),
  ];
  cullTrees(s);
  expect(s.rowTrees.map((row) => row.alpha)).toEqual([255, 0]);
});

describe('what stands in the mist', () => {
  /** A tree-like object with its own bounds, standing on a tile. */
  function standing(s: WorldRendererState, x: number, y: number, key: string): SceneNode {
    const node = new SceneNode().add(new ShapeNode().appendRect(-6, -30, 12, 30).fill(20, 90, 40)),
      foot = project(x, y);
    registerDepth(node, point(x, y), key, new Rect(foot.x - 8, foot.y - 32, 16, 34));
    s.rowTrees[0].add(node);
    return node;
  }
  /** One resident at (6, 6) seeing 8.5 tiles; the land is known round them only, or everywhere once scouted. */
  function mist(s: WorldRendererState, scoutPresent: boolean): void {
    const eye = point(6, 6),
      at = project(eye.x, eye.y);
    s.rowTrees = s.rowTrees.length ? s.rowTrees : [new SceneNode()];
    s.fogged = true;
    // The game has no fog of war; its machinery is switched on to be checked.
    s.mistLifted = false;
    s.mistField ??= new MistField();
    s.mistField.build({
      sights: scoutPresent ? [{ center: point(15, 15), radius: 8.5 }] : [{ center: eye, radius: 8.5 }],
      area: { x: -16, y: -16, w: 96, h: 96 },
      view: [at.x - 400, at.y - 300, 800, 600],
      zoom: 1,
      seconds: 0,
    });
    s.mistTick++;
  }
  it('draws a thing in sight plain, and nothing that stands on unknown land', () => {
    const { s } = world([]);
    mist(s, false);
    const near = standing(s, 4, 6, 'tree:near'),
      // Nearer the camera than the eye, twelve tiles off: its top would reach up over known ground.
      far = standing(s, 15, 15, 'tree:far');
    sortWorldObjects(s);
    expect(s.objects.children).toContain(near);
    expect(near.shade).toBeUndefined();
    expect(s.objects.children).not.toContain(far);
    // The scout moves from one tree to the other.
    mist(s, true);
    sortWorldObjects(s);
    expect(s.objects.children).toContain(far);
    expect(far.shade).toBeUndefined();
    expect(s.objects.children).not.toContain(near);
  });
  it('tints the feet of a tree at the soft inside edge of live sight', () => {
    const { s } = world([]);
    mist(s, false);
    const tree = standing(s, 13, 6, 'tree:edge');
    sortWorldObjects(s);
    expect(s.objects.children).toContain(tree);
    expect(tree.shade?.rise?.height).toBe(mistRules.layer);
    expect(tree.shade?.strength).toBeGreaterThan(tree.shade?.rise?.top ?? 0);
  });
  it('keeps a thing whose ground the bank has darkened, and one just past the black edge, and takes it away farther off', () => {
    const { s } = world([]);
    mist(s, false);
    // 8.1 tiles from the eye the bank has darkened the ground by two thirds; 9.3 tiles off it is black, just past
    // the rim of sight; twelve tiles off the thing has faded out.
    const sinking = standing(s, 6, 14.1, 'tree:sinking'),
      past = standing(s, 6, 15.3, 'tree:past'),
      gone = standing(s, 6, 18, 'tree:gone');
    sortWorldObjects(s);
    expect(s.objects.children).toContain(sinking);
    expect(s.objects.children).toContain(past);
    expect(s.objects.children).not.toContain(gone);
    // Dark from its foot, lighter above the mist, like the ground round it.
    expect(sinking.shade!.strength).toBeGreaterThan(200);
    expect(sinking.shade!.rise!.top).toBeLessThan(sinking.shade!.strength);
    // Past the black edge its foot is all but black and the rest of it dim, not yet black.
    expect(past.shade!.strength).toBeGreaterThan(240);
    expect(past.shade!.rise!.top).toBeGreaterThan(100);
    expect(past.shade!.rise!.top).toBeLessThan(230);
  });
  it('shows everything plain in the editors and when the mist is lifted', () => {
    const { s } = world([]);
    mist(s, false);
    const far = standing(s, 15, 15, 'tree:far');
    sortWorldObjects(s);
    expect(s.objects.children).not.toContain(far);
    s.mistLifted = true;
    sortWorldObjects(s);
    expect(s.objects.children).toContain(far);
    expect(far.shade).toBeUndefined();
    // Unknown land, in an editor: there is no mist there at all.
    s.mistLifted = false;
    mist(s, false);
    s.editorView = true;
    sortWorldObjects(s);
    expect(s.objects.children).toContain(far);
  });
  it('hides a discovered landmark again when the scout leaves', () => {
    const { s } = world([]);
    mist(s, false);
    const landmark = (x: number, y: number, key: string) => {
      const node = new SceneNode().add(new ShapeNode().appendRect(-40, -200, 80, 200).fill(150, 150, 150));
      registerDepth(node, new Footprint(point(x, y), 3, 0), key);
      s.rowTrees[0].add(node);
      return node;
    };
    // Far outside the picture: its ground is not in the fields at all.
    const far = landmark(70, 70, 'landmark:far');
    sortWorldObjects(s);
    expect(s.objects.children).not.toContain(far);
    // Beside the eye, on ground in sight.
    const near = landmark(16, 16, 'landmark:near');
    mist(s, true);
    sortWorldObjects(s);
    expect(s.objects.children).toContain(near);
    mist(s, false);
    sortWorldObjects(s);
    expect(s.objects.children).not.toContain(near);
  });
  it('lies on the ground under all that stands; cloud shadows fall over everything and over the day light', () => {
    const { s } = world([]),
      order = (layer: SceneNode) => s.world.children.indexOf(layer);
    expect(order(s.mist)).toBeGreaterThan(-1);
    expect(order(s.mist)).toBeLessThan(order(s.objects));
    expect(order(s.clouds)).toBeGreaterThan(order(s.objects));
    expect(order(s.clouds)).toBeGreaterThan(order(s.sunlight));
    expect(order(s.clouds)).toBeLessThan(order(s.darkness));
  });
});
