// Smooths movement between the 60 Hz simulation ticks for Odin, guardians and small units seen up close.
import { point, type Point } from '../../../../packages/engine/src/geometry';
import { MonsterRank } from '../../../../packages/engine/src/combat-events';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import type { Town } from '../../../../packages/engine/src/town';

interface Moving {
  position: Point;
}
/** A unit that moved farther than this in one tick leapt (a door, a return to the camp): it is drawn where it is. */
export const leap = 1.2;

const before = new WeakMap<Town, Map<Moving, Point>>();
/** Where each unit drawn between ticks was shown in the last frame. */
const shownAt = new WeakMap<Town, Map<Moving, Point>>();

function units(town: Town, smoothSmallUnits: boolean): Moving[][] {
  if (smoothSmallUnits) return [town.folk, town.beasts, town.animals];
  const odin = odinOf(town);
  return [odin ? [odin] : [], town.beasts.filter(beast => beast.rank === MonsterRank.Guardian)];
}

/** Remembers the units that need interpolation just before the last tick of a frame. */
export function beforeTick(town: Town, smoothSmallUnits = true): void {
  const known = before.get(town),
    kept = new Map<Moving, Point>();
  for (const group of units(town, smoothSmallUnits))
    for (const unit of group) {
      const at = known?.get(unit);
      if (at) {
        at.x = unit.position.x;
        at.y = unit.position.y;
        kept.set(unit, at);
      } else kept.set(unit, { x: unit.position.x, y: unit.position.y });
    }
  before.set(town, kept);
}

/** Forgets what was remembered, as after a load or a leap of the clock: the next frame draws everyone where they are. */
export function forgetTicks(town: Town): void {
  before.delete(town);
}

/**
 * Puts every unit `share` (0 to 1) of the way from where it stood before the last tick to where it stands, for
 * drawing; the returned function puts them back. A unit whose place was changed meanwhile keeps the new place.
 */
export function presentBetweenTicks(town: Town, share: number, smoothSmallUnits = true): () => void {
  const known = before.get(town),
    drawn = new Map<Moving, Point>();
  shownAt.set(town, drawn);
  if (!known || !(share < 1)) return () => {};
  const shown: [Moving, Point, Point][] = [];
  for (const group of units(town, smoothSmallUnits))
    for (const unit of group) {
      const was = known.get(unit),
        now = unit.position;
      if (!was || (was.x === now.x && was.y === now.y)) continue;
      const dx = now.x - was.x,
        dy = now.y - was.y;
      if (dx * dx + dy * dy > leap * leap) continue;
      const at = point(was.x + dx * share, was.y + dy * share);
      unit.position = at;
      drawn.set(unit, at);
      shown.push([unit, now, at]);
    }
  return () => {
    for (const [unit, now, at] of shown) if (unit.position === at) unit.position = now;
  };
}

/**
 * Where a unit is drawn this frame: what is pinned beside it on screen (the Act prompt, Odin's mana bar) follows this,
 * not the tick's position, or it shakes against the figure while it walks.
 */
export function shownPosition(town: Town, unit: Moving): Point {
  return shownAt.get(town)?.get(unit) ?? unit.position;
}
