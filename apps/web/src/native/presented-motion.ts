// Smooths world movement between the 60 Hz simulation ticks.
import { point, type Point } from '../../../../packages/engine/src/geometry';
import type { Town } from '../../../../packages/engine/src/town';

interface Moving {
  position: Point;
}
/** A unit that moved farther than this in one tick leapt (a door, a return to the camp): it is drawn where it is. */
export const leap = 1.2;

interface Sample {
  tick: number;
  x: number;
  y: number;
  frame: number;
  shown?: Point;
}
interface Motion {
  tick: number;
  frame: number;
  units: WeakMap<Moving, Sample>;
}
const motion = new WeakMap<Town, Motion>();
const unchanged = () => {};
/** Remembers the last tick without rebuilding a roster index on every frame. A removed unit's entry can expire. */
export function beforeTick(town: Town): void {
  let state = motion.get(town);
  if (!state) motion.set(town, state = { tick: 0, frame: 0, units: new WeakMap() });
  const tick = ++state.tick;
  for (const group of [town.folk, town.beasts, town.animals])
    for (const unit of group) {
      const { x, y } = unit.position, sample = state.units.get(unit);
      if (sample) {
        sample.x = x;
        sample.y = y;
        sample.tick = tick;
      } else state.units.set(unit, { x, y, tick, frame: -1 });
    }
}

/** After a load or leap the next frame draws everyone at their current position. */
export function forgetTicks(town: Town): void {
  const state = motion.get(town);
  if (state) ++state.tick;
}

/**
 * Puts each mover between its last two tick positions for drawing. Keep the original point and restore it only
 * if nobody moved that unit meanwhile. A reference retained by the HUD continues to describe that one frame.
 */
export function presentBetweenTicks(town: Town, share: number): () => void {
  const state = motion.get(town);
  if (!state) return unchanged;
  const frame = ++state.frame;
  if (!(share < 1)) return unchanged;
  const moved: Moving[] = [], originals: Point[] = [], shown: Point[] = [];
  for (const group of [town.folk, town.beasts, town.animals])
    for (const unit of group) {
      const was = state.units.get(unit), now = unit.position;
      if (!was || was.tick !== state.tick || (was.x === now.x && was.y === now.y)) continue;
      const dx = now.x - was.x, dy = now.y - was.y;
      if (dx * dx + dy * dy > leap * leap) continue;
      const at = point(was.x + dx * share, was.y + dy * share);
      unit.position = at;
      was.frame = frame;
      was.shown = at;
      moved.push(unit);
      originals.push(now);
      shown.push(at);
    }
  if (!moved.length) return unchanged;
  return () => {
    for (let i = 0; i < moved.length; ++i)
      if (moved[i].position === shown[i]) moved[i].position = originals[i];
  };
}

/**
 * Where a unit is drawn this frame: what is pinned beside it on screen (the Act prompt, Odin's mana bar) follows this,
 * not the tick's position, or it shakes against the figure while it walks.
 */
export function shownPosition(town: Town, unit: Moving): Point {
  const state = motion.get(town), sample = state?.units.get(unit);
  if (sample?.shown && sample.frame === state?.frame) return sample.shown;
  return unit.position;
}
