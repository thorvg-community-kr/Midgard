// Zooming eases by the frames' own time about the view's middle, which the follow keeps on Odin, so the view never
// jumps toward the pointer and back; and the tree children's drawing cut does not flicker at its line.
import { describe, expect, it } from 'vitest';
import { Camera } from '../../packages/engine/src/geometry';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { Tool } from '../../packages/engine/src/game-tools';
import { easeZoom, zoomBy, type GameInputApp } from '../../apps/web/src/native/game-input';
import { sproutViewCutHeld } from '../../packages/native-renderer/src/sprout-figure';

function view(): GameInputApp {
  return {
    town: newOdinTown(5),
    camera: new Camera(1000, 500, 3),
    viewWidth: 1200,
    viewHeight: 760,
    touchMode: false,
    touchPlacement: null,
    tool: Tool.Select,
    zoomGoal: -1,
    zoomAnchor: null,
    renderer: { invalidatePresentation() {} },
    hoveredWorldTarget: null,
    pointerMove() {},
  } as unknown as GameInputApp;
}

describe('zooming the view that follows Odin', () => {
  it('eases one notch in over a quarter second, never moving the view to the pointer', () => {
    const app = view();
    // One notch in, the pointer far off to a side.
    zoomBy.call(app, 1.12, { x: 1100, y: 100 });
    expect(app.camera.zoom).toBe(3);
    let last = 3;
    for (let i = 0; i < 15; i++) {
      easeZoom.call(app, 1 / 60);
      // Each sixtieth a small step, in, never back.
      expect(app.camera.zoom).toBeGreaterThan(last);
      expect(app.camera.zoom / last).toBeLessThan(1.03);
      last = app.camera.zoom;
      expect([app.camera.x, app.camera.y]).toEqual([1000, 500]);
    }
    expect(app.camera.zoom).toBeCloseTo(3.36, 1);
    for (let i = 0; i < 30; i++) easeZoom.call(app, 1 / 60);
    expect(app.camera.zoom).toBeCloseTo(3.36, 5);
    expect(app.zoomGoal).toBe(-1);
  });
  it('gives the same zoom for the same notches at 60 and at 144 frames a second', () => {
    const at = (hz: number) => {
      const app = view();
      zoomBy.call(app, 1.12, { x: 600, y: 380 });
      zoomBy.call(app, 1.12, { x: 600, y: 380 });
      // A sixth of a second: 10 frames at 60, 24 at 144.
      for (let i = 0; i < hz / 6; i++) easeZoom.call(app, 1 / hz);
      return app.camera.zoom;
    };
    expect(at(144)).toBeCloseTo(at(60), 3);
  });
});

describe("the tree children's drawing cut", () => {
  it('holds its cut while the zoom rests near the line between two cuts', () => {
    // The fine cut begins at 36 px, at zoom 3.16 for a tree child 11.4 px tall at zoom 1.
    expect(sproutViewCutHeld(3.1, 3, null)).toBe('middle');
    expect(sproutViewCutHeld(3.1, 3, 'fine')).toBe('fine');
    expect(sproutViewCutHeld(3.2, 3, 'middle')).toBe('middle');
    expect(sproutViewCutHeld(3.4, 3, 'middle')).toBe('fine');
    expect(sproutViewCutHeld(2.9, 3, 'fine')).toBe('middle');
  });
});
