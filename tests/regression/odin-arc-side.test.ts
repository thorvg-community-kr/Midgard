import { expect, it } from 'vitest';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { point } from '../../packages/engine/src/geometry';
import { Rect } from '../../packages/native-ui/src';
import { arcAt, odinBody } from '../../apps/web/src/native/odin-arc';

const app = (width: number) =>
  ({
    town: newOdinTown(5),
    touchMode: false,
    viewWidth: width,
    viewHeight: 900,
    camera: { zoom: 1.4 },
    timeExpanded: false,
    timePanelBounds: new Rect(),
    context: { textWidth: (text: string, size: number) => text.length * size * 0.55, controlBounds: () => [] },
    renderer: null,
    toScreen: (at: { x: number; y: number }) => at,
  }) as never;

it('Odin\'s buttons stay at his right near the right edge of the screen, pushed in rather than swung to his left', () => {
  const view = app(1000),
    free = arcAt(view, point(200, 450)),
    reach = Math.max(...[...Object.values(free.tiles), free.slider, free.stats].map((r) => r.x + r.w)) - 200,
    // Eight pixels short of room at his right: the buttons once swung to his left here.
    feet = point(1000 - 4 - reach + 8, 450),
    body = odinBody(view, feet),
    arc = arcAt(view, feet);
  expect(arc.side).toBe(1);
  for (const r of Object.values(arc.tiles)) {
    expect(r.x).toBeGreaterThan(feet.x);
    expect(r.intersect(body).w * r.intersect(body).h).toBe(0);
    expect(r.x + r.w).toBeLessThanOrEqual(1000 - 4);
  }
});
