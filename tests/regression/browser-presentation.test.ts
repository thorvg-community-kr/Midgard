import { afterEach, expect, it, vi } from 'vitest';
import { BrowserFrameLoop, renderPixelRatio, scenePixelRatio, WorldFrameBudget } from '../../apps/web/src/native/browser-presentation';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function display(delay: () => number) {
  vi.useFakeTimers();
  const doc = { hidden: false }, callbacks = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', { setTimeout });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  const draw = vi.fn(), loop = new BrowserFrameLoop(draw, delay, 1000 / 60);
  const refresh = (at: number) => {
    vi.advanceTimersByTime(Math.round(at) - performance.now());
    const waiting = [...callbacks.values()];
    callbacks.clear();
    for (const callback of waiting) callback(at);
  };
  return { loop, draw, refresh, doc, callbacks };
}

it('limits supersampling and keeps the splash and world at or above CSS resolution', () => {
  expect(renderPixelRatio(820, 1180, 2, true)).toBe(1);
  expect(renderPixelRatio(1440, 900, 2, false)).toBe(1);
  expect(renderPixelRatio(1440, 900, 1, false)).toBe(1);
  expect(scenePixelRatio(1440, 900, 2)).toBe(1);
  expect(renderPixelRatio(390, 844, 3, true)).toBeCloseTo(1.458);
  expect(renderPixelRatio(320, 568, 3, true)).toBe(1.75);
  expect(renderPixelRatio(390, 844, 1, true)).toBe(1);
  expect(renderPixelRatio(800, 500, 1, false)).toBe(1);
  expect(renderPixelRatio(800, 500, 0.75, false)).toBe(1);
});

it('lowers world resolution on sustained presentation stalls and leaves intentional pacing and CPU hitches alone', () => {
  const budget = new WorldFrameBudget();
  for (let i = 0; i < 12; i++) budget.record(33, 1000 / 30, 3);
  for (let i = 0; i < 12; i++) budget.record(24, 0, 22);
  for (let i = 0; i < 12; i++) budget.record(i === 4 ? 33 : 16.7, 0, 3);
  expect(budget.pixels).toBe(700_000);

  for (let i = 0; i < 12; i++) budget.record(24, 0, 3);
  expect(budget.pixels).toBe(490_000);
  const ratio = renderPixelRatio(390, 844, 2, true, budget.pixels);
  expect(390 * 844 * ratio ** 2).toBeCloseTo(490_000);

  for (let i = 0; i < 48; i++) budget.record(33, 0, 3);
  expect(budget.pixels).toBe(280_000);
  expect(renderPixelRatio(390, 844, 2, true, budget.pixels)).toBe(1);
});

it.each([[1 / 30, 30], [0, 60]])('paces a 120 Hz screen with a frame delay of %f seconds', (delay, count) => {
  const { loop, refresh, draw } = display(() => delay);
  loop.start();
  for (let i = 0; i < 120; i++) refresh(i * 1000 / 120);
  expect(draw).toHaveBeenCalledTimes(count);
  loop.stop();
});

it('wakes a sleeping menu for input, suspends while hidden and excludes hidden time on return', () => {
  const { loop, refresh, draw, doc, callbacks } = display(() => 0.5);
  loop.start();
  refresh(0);
  expect(callbacks.size).toBe(0);
  refresh(120);
  expect(draw).toHaveBeenCalledTimes(1);
  loop.wake();
  refresh(128);
  expect(draw).toHaveBeenCalledTimes(2);
  doc.hidden = true;
  loop.visibilityChanged();
  loop.wake();
  refresh(10_128);
  expect(draw).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
  doc.hidden = false;
  loop.visibilityChanged();
  refresh(10_144);
  expect(draw).toHaveBeenLastCalledWith(0.144);
  loop.stop();
  loop.wake();
  expect(callbacks.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps drawing after a frame that throws, so the game never stands still until the next input', () => {
  const { loop, refresh, draw } = display(() => 0);
  draw.mockImplementationOnce(() => {
    throw new Error('frame');
  });
  loop.start();
  expect(() => refresh(0)).toThrow('frame');
  refresh(1000 / 60);
  refresh(2000 / 60);
  expect(draw).toHaveBeenCalledTimes(3);
  loop.stop();
});
