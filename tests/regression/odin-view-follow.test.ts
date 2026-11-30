import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { point, project } from '../../packages/engine/src/geometry';
import { odinFrame } from '../../apps/web/src/native/odin-controls';
import { Tool } from '../../packages/engine/src/game-tools';
import type { GameCommandApp } from '../../apps/web/src/native/game-commands';

/** How far the view trails Odin across the screen, frame by frame, as he walks 200 px a second (zoom 1) to the right. */
function trail(frameTimes: number[]): number[] {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    // From the shore's left, so that his walk ends far from the way in the view leans toward (`view-lean.ts`).
    start = town.grid.nearestWalkable(point(odin.position.x - 6, odin.position.y + 6)),
    app = {
      town,
      camera: { x: 0, y: 0, zoom: 1 },
      context: { time: () => 0 },
      mouse: point(-1, -1),
      renderer: { invalidatePresentation() {} },
      theme: { reducedMotion: false },
      touchPlacement: null,
      tool: Tool.Select,
      selected: -1,
      viewWidth: 960,
      viewHeight: 600,
      hoveredWorldTarget: null,
      // No zoom is asked for here.
      easeZoom() {},
    } as unknown as GameCommandApp;
  const lag: number[] = [];
  let last = 0;
  for (const t of frameTimes) {
    // Across the screen: a world step of (1, -1) is 64 px to the right.
    const along = (200 / 64) * t;
    odin.position = point(start.x + along, start.y - along);
    odinFrame(app, t - last);
    last = t;
    lag.push(project(odin.position.x, odin.position.y).x - app.camera.x);
  }
  return lag.slice(60);
}
const times = (count: number, hz: number, missed = 0) =>
  Array.from({ length: count }, (_, i) => i / hz).filter((_, i) => !missed || i % missed !== 0);

describe('the view following Odin', () => {
  it('trails him by the same distance whether frames come evenly, are missed or come at 144 a second', () => {
    // Per sixtieth he moves 3.33 px and the view closes 0.18 of the gap: it trails by 3.33 * 0.82 / 0.18 = 15.19 px.
    for (const lag of trail(times(180, 60))) expect(lag).toBeCloseTo(15.19, 1);
    // A missed frame does not let him run ahead of the view and spring back.
    for (const lag of trail(times(200, 60, 9))) expect(Math.abs(lag - 15.19)).toBeLessThan(0.1);
    for (const lag of trail(times(400, 144))) expect(Math.abs(lag - 15.19)).toBeLessThan(1.2);
  });
});
