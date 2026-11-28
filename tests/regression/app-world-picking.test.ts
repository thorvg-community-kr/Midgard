import { describe, expect, it, vi } from 'vitest';
import { presentedHit as hit } from './fixtures/presented-hit';
import { point, Camera } from '../../packages/engine/src/geometry';
import { Tool } from '../../packages/engine/src/game-tools';
import { personAt, pointerMove, zoomBy, sceneEvent } from '../../apps/web/src/native/game-input';
import type { GameCommandApp } from '../../apps/web/src/native/game-commands';
import { hoveredTarget, refreshHoveredTarget } from '../../apps/web/src/native/world-targets';

function fixture() {
  const app = {
    mouse: point(50, 40),
    cursor: point(12, 12),
    tool: Tool.Select,
    selected: -1,
    scenePick: -1,
    hoveredWorldTarget: { screen: point(50, 40), hit: hit('building', 8) },
    context: { controlAt: () => false },
    renderer: { pick: vi.fn() },
    town: {},
    camera: { zoom: 1 },
  } as unknown as GameCommandApp;
  return { app };
}
describe('one presented world hit across input paths', () => {
  it('returns no type-specific hit behind a different front object', () => {
    const { app } = fixture();
    expect(personAt.call(app, app.mouse)).toBe(-1);
  });
  it('reads hover only from the matching presented cache, without native queries during rendering', () => {
    const { app } = fixture();
    expect(hoveredTarget(app)).toMatchObject({ kind: 'building', id: 8 });
    app.mouse = point(51, 40);
    expect(hoveredTarget(app)).toBeNull();
    expect(app.renderer.pick).not.toHaveBeenCalled();
  });
  it('pointer refresh stores one winner while HUD reads never invoke native picking', () => {
    const { app } = fixture();
    app.renderer.pick = vi.fn(() => hit('tree', 100, 0) as any);
    app.camera = new Camera();
    app.viewWidth = 100;
    app.viewHeight = 100;
    app.sampleRoad = vi.fn();
    app.context.pointerMove = vi.fn();
    pointerMove.call(app, 70, 60);
    expect(app.renderer.pick).toHaveBeenCalledExactlyOnceWith(point(70, 60));
    expect(hoveredTarget(app)).toEqual({ kind: 'tree', id: 100, instanceIndex: 0 });
    expect(app.renderer.pick).toHaveBeenCalledTimes(1);
    app.context.controlAt = () => ({}) as any;
    refreshHoveredTarget(app);
    expect(hoveredTarget(app)).toBeNull();
    expect(app.renderer.pick).toHaveBeenCalledTimes(1);
  });
  it('zoom invalidates the old presentation before refreshing a stationary pointer', () => {
    const { app } = fixture();
    let ready = true;
    app.camera = new Camera();
    app.viewWidth = 100;
    app.viewHeight = 100;
    app.renderer.invalidatePresentation = vi.fn(() => {
      ready = false;
    });
    app.renderer.pick = vi.fn(() => (ready ? (hit('building', 8) as any) : null));
    app.sampleRoad = vi.fn();
    app.context.pointerMove = vi.fn();
    app.pointerMove = pointerMove.bind(app);
    zoomBy.call(app, 2, app.mouse);
    expect(app.renderer.invalidatePresentation).toHaveBeenCalledOnce();
    expect(hoveredTarget(app)).toBeNull();
  });
  it('scene editing also avoids selecting a building behind a front monster', () => {
    const { app } = fixture();
    app.camera = new Camera();
    app.viewWidth = 100;
    app.viewHeight = 100;
    app.renderer.pick = vi.fn(() => hit('monster', 44) as any);
    app.town.buildingAt = vi.fn(() => 8);
    app.personAt = personAt.bind(app);
    app.selectBuilding = vi.fn();
    sceneEvent.call(app, { type: 'PointerDown', x: 50, y: 40, button: 1 } as any);
    expect(app.selectBuilding).not.toHaveBeenCalled();
    expect(app.selected).toBe(-1);
    expect(app.scenePick).toBe(-1);
    expect(app.sceneDragOrigin).toBeNull();
  });
});
