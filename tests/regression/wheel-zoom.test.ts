import { describe, expect, it } from 'vitest';
import { Camera } from '../../packages/engine/src/geometry';
import { Tool } from '../../packages/engine/src/game-tools';
import { wheel, zoomBy } from '../../apps/web/src/native/game-input';
import { WheelNotches } from '../../apps/web/src/native/wheel-notches';
import type { GameInputApp } from '../../apps/web/src/native/game-input';

function view(width: number, height: number, touchMode: boolean) {
  return {
    tool: Tool.Select,
    freeAngle: 0,
    camera: new Camera(0, 0, 12),
    viewWidth: width,
    viewHeight: height,
    touchMode,
    renderer: { invalidatePresentation: () => {} },
    pointerMove: () => {},
    zoomBy,
  } as unknown as GameInputApp;
}
function notchesOut(app: GameInputApp, count: number): number {
  for (let i = 0; i < count; i++) wheel.call(app, app.viewWidth / 2, app.viewHeight / 2, -1);
  return app.camera.zoom;
}

describe('the wheel', () => {
  it('counts one notch of a notched wheel as one notch in every browser', () => {
    const linuxChrome = new WheelNotches();
    linuxChrome.notches(53, 0);
    expect(linuxChrome.notches(53, 0)).toBeCloseTo(-1);
    expect(linuxChrome.notches(106, 0)).toBeCloseTo(-2);
    expect(linuxChrome.notches(-53, 0)).toBeCloseTo(1);
    expect(new WheelNotches().notches(-100, 0)).toBeCloseTo(1);
    expect(new WheelNotches().notches(3, 1)).toBeCloseTo(-1);
  });
  it('draws the view back fourteen notches from the closest and no farther', () => {
    const app = view(1400, 900, false),
      thirteen = notchesOut(app, 13),
      fourteen = notchesOut(app, 1);
    expect(thirteen).toBeGreaterThan(fourteen);
    expect(fourteen).toBeCloseTo(12 / 1.12 ** 14, 4);
    expect(notchesOut(app, 1)).toBe(fourteen);
  });
  it('lets a phone draw back to as much land across its narrow side as a desktop window shows', () => {
    expect(notchesOut(view(390, 844, true), 40)).toBeLessThan(notchesOut(view(1400, 900, false), 40));
  });
});
