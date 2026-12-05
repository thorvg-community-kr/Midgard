import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { point, project } from '../../packages/engine/src/geometry';
import { beginGiveLife, pressGiveLife } from '../../packages/engine/src/sprouts';
import { firstLifeRules, firstLifeShake, firstLifeTold } from '../../apps/web/src/native/first-life-moment';
import { easeZoom } from '../../apps/web/src/native/game-input';
import { odinFrame } from '../../apps/web/src/native/odin-controls';
import { nearestLifeTree } from '../../apps/web/src/native/placement-mode';
import { beforeTick, presentBetweenTicks } from '../../apps/web/src/native/presented-motion';
import { Tool } from '../../packages/engine/src/game-tools';
import type { GameCommandApp } from '../../apps/web/src/native/game-commands';

function setupView() {
  const town = newOdinTown(5),
    odin = odinOf(town)!,
    start = town.grid.nearestWalkable(point(odin.position.x - 6, odin.position.y + 6)),
    camera = { x: 0, y: 0, zoom: 1 },
    app = {
      town,
      camera,
      zoomGoal: -1,
      zoomAnchor: null,
      context: { time: () => 0 },
      mouse: point(-1, -1),
      renderer: { view: camera, invalidatePresentation() {} },
      theme: { reducedMotion: false },
      touchPlacement: null,
      tool: Tool.Select,
      selected: -1,
      viewWidth: 960,
      viewHeight: 600,
      hoveredWorldTarget: null,
      easeZoom,
    } as unknown as GameCommandApp;
  return { town, odin, start, app };
}

/** How far the view trails Odin across the screen, frame by frame, as he walks 200 px a second (zoom 1) to the right. */
function trail(frameTimes: number[]): number[] {
  const { odin, start, app } = setupView(), lag: number[] = [];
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
  it('keeps the steered figure in place on screen as its displayed footsteps slide along a shore and stop', () => {
    const { town, odin, start, app } = setupView(), dt = 1 / 60;
    odin.position = start;
    app.camera.zoom = 4;
    odinFrame(app, dt);
    steerOdin(town, point(1, -1));
    const screenOffset = () => {
      const p = project(odin.position.x, odin.position.y);
      return [(p.x - app.camera.x) * app.camera.zoom, (p.y - app.camera.y) * app.camera.zoom];
    };
    const [x, y] = screenOffset();
    const checkFrame = (elapsed: number) => {
      odinFrame(app, elapsed);
      const [shownX, shownY] = screenOffset();
      expect(shownX).toBeCloseTo(x, 2);
      expect(shownY).toBeCloseTo(y, 2);
    };
    for (let i = 1; i <= 90; ++i) {
      // Both axes advance in the open, then only one along the shore, then neither at its end.
      odin.position = point(start.x + Math.min(i, 60) / 60, start.y - Math.min(i, 30) / 60);
      checkFrame(dt);
    }
    // Release the key halfway through drawing a step away from the shore on a 240 Hz screen.
    steerOdin(town, point(-1, 1));
    beforeTick(town);
    odin.position = point(odin.position.x - 1 / 60, odin.position.y + 1 / 60);
    for (let frame = 1; frame <= 4; ++frame) {
      if (frame === 2) steerOdin(town, point());
      const restore = presentBetweenTicks(town, frame / 4);
      checkFrame(dt / 4);
      restore();
    }
  });
  it('returns from the visible framing when the player walks during the first birth', () => {
    const { town, odin, app } = setupView(), dt = 1 / 60, baseZoom = 4;
    const tick = () => { town.advance(dt); odinFrame(app, dt); };
    const offset = () => {
      const foot = project(odin.position.x, odin.position.y), kick = firstLifeShake(app);
      return Math.hypot(foot.x - app.camera.x - kick.x, foot.y - 24 - app.camera.y - kick.y) * app.camera.zoom;
    };
    app.camera.zoom = baseZoom;
    odinFrame(app, dt);
    const tree = nearestLifeTree(town)!;
    expect(beginGiveLife(town, tree.id)).toBe(true);
    for (let i = 0; i < 300 && !town.told.includes(firstLifeTold); ++i) {
      if (i % 6 === 0) pressGiveLife(town, tree.id);
      tick();
    }
    expect(town.told).toContain(firstLifeTold);
    let zoom = app.camera.zoom, gap = offset();
    expect(zoom).toBeGreaterThan(baseZoom);
    expect(zoom).toBeLessThan(baseZoom * firstLifeRules.punch);
    expect(gap).toBeGreaterThan(1);
    steerOdin(town, point(1, -1));
    odinFrame(app, 0);
    expect(offset()).toBeCloseTo(gap, 4);
    expect(firstLifeShake(app)).toEqual(point());
    for (let i = 0; i < 120; ++i) {
      tick();
      const nextGap = offset();
      expect(nextGap).toBeLessThanOrEqual(gap + 0.001);
      expect(app.camera.zoom).toBeLessThanOrEqual(zoom);
      gap = nextGap;
      zoom = app.camera.zoom;
    }
    expect(gap).toBeLessThan(0.1);
    expect(zoom).toBeCloseTo(baseZoom, 3);
  });
  it('trails him by the same distance whether frames come evenly, are missed or come at 144 a second', () => {
    // Per sixtieth he moves 3.33 px and the view closes 0.18 of the gap: it trails by 3.33 * 0.82 / 0.18 = 15.19 px.
    for (const lag of trail(times(180, 60))) expect(lag).toBeCloseTo(15.19, 1);
    // A missed frame does not let him run ahead of the view and spring back.
    for (const lag of trail(times(200, 60, 9))) expect(Math.abs(lag - 15.19)).toBeLessThan(0.1);
    for (const lag of trail(times(400, 144))) expect(Math.abs(lag - 15.19)).toBeLessThan(1.2);
  });
});
