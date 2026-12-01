// Placing by drag, with the rounds' experiment on (`night-roles.ts`). The user, 2026-12-01: "Unit placement (drag the
// current units to move them and place them → they fight).", then "make it possible to set whether it holds or goes
// forward: a path can be given." This is the one act that picks a unit: a press on a tree child (or on an empty slot's
// mark) dragged and let go puts its slot where it was let go, to hold there; a drag that pauses a moment (`pause`) sets
// the place where it paused and then draws the path it will advance along at dawn, to where it is let go. Let go on
// Odin, the slot is taken away and its unit given back to the share. A press that does not move does what a press on
// the world did before. Units are small, so a press takes the nearest within a generous radius, a finger's on touch.
// Transient, never saved.
import { distance, point, project, unproject, type Point } from '../../../../packages/engine/src/geometry';
import { experiment } from '../../../../packages/engine/src/experiments';
import { moveSlot, placeUnit, removeSlot, slotOf, slotsOf } from '../../../../packages/engine/src/night-roles';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { mergeByHand, mergePartners } from '../../../../packages/engine/src/sprout-merge';
import { notNowNote } from '../../../../packages/engine/src/battle-state';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import type { Town } from '../../../../packages/engine/src/town';
import type { GameCommandApp } from './game-commands';

export const dragRules = {
  /** Screen pixels about a tree child's middle within which a press takes it: a mouse's and a finger's. */
  mouse: 18,
  finger: 30,
  /** Screen pixels a press must move before it is a drag. */
  moved: 8,
  /** World pixels from the feet up to a tree child's middle at zoom 1. */
  lift: 8,
  /** Seconds a drag must rest before its place is set and what follows draws the path; tiles between path points. */
  pause: 0.4,
  still: 6,
  step: 1.2,
  /** Tiles from Odin within which a drop gives the unit back to the share. */
  toOdin: 1.2,
};
interface Drag {
  /** The unit taken up, or -1 for an empty slot's mark (`slot`). */
  id: number;
  slot: number;
  from: Point;
  at: Point;
  moved: boolean;
  /** Interface seconds of the last move, where the place was set by a pause, and the path drawn after it (world). */
  movedAt: number;
  anchor: Point | null;
  path: Point[];
}
const drags = new WeakMap<Town, Drag>();
/** The tree child, or else the empty slot, under a press at `screen`: the nearest within the radius. */
export function unitUnder(app: GameCommandApp, screen: Point, touch: boolean, except = -1): { id: number; slot: number } | null {
  const reach = touch ? dragRules.finger : dragRules.mouse,
    zoom = app.camera.zoom ?? 1,
    at = (q: Point, lift: number) => {
      const s = app.camera.toScreen(project(q.x, q.y), app.viewWidth, app.viewHeight);
      return distance(point(s.x, s.y - lift * zoom), screen);
    };
  let best: { id: number; slot: number } | null = null, gap = reach;
  for (const p of app.town.folk) {
    if (!isSprout(p) || p.health <= 0 || p.inside || p.id === except) continue;
    const d = at(p.position, dragRules.lift);
    if (d < gap) [best, gap] = [{ id: p.id, slot: slotOf(app.town, p.id)?.id ?? -1 }, d];
  }
  if (!best) for (const slot of slotsOf(app.town)) {
    if (slot.unit >= 0) continue;
    const d = at(slot.at, 0);
    if (d < gap) [best, gap] = [{ id: -1, slot: slot.id }, d];
  }
  return best;
}
const worldAt = (app: GameCommandApp, screen: Point): Point => {
  const at = app.camera.toWorld(screen, app.viewWidth, app.viewHeight);
  return unproject(at.x, at.y);
};
/** A press on the world: true when it took a tree child up (`experiment('rounds')` only). */
export function startDrag(app: GameCommandApp, screen: Point, touch: boolean): boolean {
  if (!experiment('rounds')) return false;
  const under = unitUnder(app, screen, touch);
  if (!under) return false;
  drags.set(app.town, { ...under, from: screen, at: screen, moved: false, movedAt: app.context.time(), anchor: null, path: [] });
  return true;
}
export const dragging = (town: Town): boolean => drags.has(town);
/** The tree child the press took up (-1 for an empty slot's mark), or -1 when none. */
export const draggedUnit = (town: Town): number => drags.get(town)?.id ?? -1;
/** True once the press on a tree child has moved far enough to be a drag. */
export const dragMoved = (town: Town): boolean => !!drags.get(town)?.moved;
export function moveDrag(app: GameCommandApp, screen: Point): void {
  const drag = drags.get(app.town);
  if (!drag) return;
  const now = app.context.time(), step = distance(drag.at, screen);
  if (step < 1) return;
  // A rest before this move: the place is where it rested, and from now on the drag draws the path.
  if (drag.moved && !drag.anchor && now - drag.movedAt >= dragRules.pause && step < dragRules.still * 4) drag.anchor = worldAt(app, drag.at);
  drag.at = screen;
  drag.movedAt = now;
  drag.moved ||= distance(drag.from, screen) > dragRules.moved;
  if (drag.anchor) {
    const here = worldAt(app, screen), last = drag.path.at(-1) ?? drag.anchor;
    if (distance(here, last) >= dragRules.step) drag.path.push(here);
  }
}
/** Let go: placed where it was let go, or back to the share on Odin. False when it never moved (a plain press). */
export function endDrag(app: GameCommandApp, screen: Point): boolean {
  const town = app.town, drag = drags.get(town);
  drags.delete(town);
  if (!drag?.moved) return false;
  const end = worldAt(app, screen), odin = odinOf(town),
    at = drag.anchor ?? end,
    path = drag.anchor ? [...drag.path.filter((q) => distance(q, end) >= dragRules.step / 2), end] : [];
  // Let go on another of its kind and tier: the merge by hand (`mergeByHand`); why not, as a small line beside Odin.
  const onto = drag.id >= 0 && !drag.anchor ? unitUnder(app, screen, app.touchMode, drag.id) : null;
  if (onto && onto.id >= 0) {
    const merged = mergeByHand(town, drag.id, onto.id);
    if (merged === 'merged') return true;
    if (merged !== 'not alike') {
      notes.set(town, { text: merged === 'not now' ? notNowNote(town) : needsFour, at: app.context.time() });
      return true;
    }
  }
  if (odin && distance(end, odin.position) <= dragRules.toOdin) {
    if (drag.slot >= 0) removeSlot(town, drag.slot);
  } else if (drag.id >= 0) placeUnit(town, drag.id, at, path);
  else moveSlot(town, drag.slot, at, path);
  return true;
}
/** Why a merge by hand was refused, a small line beside Odin for `noteSeconds`. */
export const needsFour = 'Needs four of a kind';
const noteSeconds = 2;
const notes = new WeakMap<Town, { text: string; at: number }>();
export function dragNote(app: Pick<GameCommandApp, 'town' | 'context'>): string {
  const note = notes.get(app.town);
  return note && app.context.time() - note.at < noteSeconds ? note.text : '';
}
/** While a tree child is dragged, those it could merge with (`mergePartners`), and whether four are there. */
export function mergeShown(app: Pick<GameCommandApp, 'town'>): { at: Point[]; four: boolean } | null {
  const drag = drags.get(app.town), p = drag && drag.moved && drag.id >= 0 && experiment('merge') ? app.town.person(drag.id) : undefined;
  if (!p) return null;
  const partners = mergePartners(app.town, p);
  return { at: partners.map((q) => q.position), four: partners.length >= 3 };
}
export const cancelDrag = (town: Town): void => void drags.delete(town);
/** The drag as the ground marks show it: the unit taken up and the spot it would be let go at, in the world. */
export function shownDrag(app: Pick<GameCommandApp, 'town' | 'camera' | 'viewWidth' | 'viewHeight'>): { id: number; slot: number; at: Point; path: Point[] } | null {
  const drag = drags.get(app.town);
  if (!drag?.moved) return null;
  const here = worldAt(app as GameCommandApp, drag.at);
  return drag.anchor ? { id: drag.id, slot: drag.slot, at: drag.anchor, path: [...drag.path, here] } : { id: drag.id, slot: drag.slot, at: here, path: [] };
}
