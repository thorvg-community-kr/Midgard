// Selecting and placing, with the rounds' experiment on (`night-roles.ts`). The user, 2026-12-01: "Unit placement (drag
// the current units to move them and place them → they fight).", then "the unit placement feature I asked for before
// (like an RTS: select units by dragging, and place them)". So the player selects tree children and places them:
//   with a mouse a drag on open ground draws a box and selects every tree child in it (shift adds), a click on a unit
//   selects it (shift adds or takes away), a click on open ground or Esc clears; a right click on ground places the
//   selection there in ranks facing the way in, and shift + right click adds a point to its path (it advances along it
//   as the day begins);
//   on touch a finger on open ground stays the joystick, so a tap on a unit selects every one of its kind near it (a tap
//   on a selected one clears) and a tap on ground places the selection there.
// Placing only makes or moves slots (`placeGroup`, `appendPath`): no other order comes back. Transient, never saved.
import { distance, point, project, unproject, type Point } from '../../../../packages/engine/src/geometry';
import { experiment } from '../../../../packages/engine/src/experiments';
import { appendPath, layAlong, placeAlong, placeGroup } from '../../../../packages/engine/src/night-roles';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { playArea } from '../../../../packages/engine/src/play-area';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import { unitTypeOf, type UnitType } from '../../../../packages/engine/src/unit-types';
import type { Town } from '../../../../packages/engine/src/town';
import type { GameCommandApp } from './game-commands';
import { Align, Rect, type Color } from '../../../../packages/native-ui/src';
import { edgedText } from './odin-arc';
import { topBand } from './game-windows';

export const selectRules = {
  /** Screen pixels a press on open ground must move before it is a box. */
  moved: 8,
  /** Screen pixels a right drag must move before it draws a line. */
  line: 12,
  /** Tiles round a tapped unit within which its kind is taken on touch. */
  kindNear: 5,
};
interface Selection {
  ids: Set<number>;
  /** A line being drawn by a right drag (or a finger in placement), in screen pixels. */
  line: { from: Point; at: Point } | null;
  /** The box being drawn, in screen pixels. */
  box: { from: Point; at: Point } | null;
}
const selections = new WeakMap<Town, Selection>();
const selectionOf = (town: Town): Selection => {
  let s = selections.get(town);
  if (!s) selections.set(town, (s = { ids: new Set(), box: null, line: null }));
  return s;
};
/** The living tree children selected now. */
export function selected(town: Town): number[] {
  const s = selections.get(town);
  if (!s) return [];
  for (const id of s.ids) if ((town.person(id)?.health ?? 0) <= 0) s.ids.delete(id);
  return [...s.ids];
}
export const clearSelection = (town: Town): boolean => {
  const s = selections.get(town);
  if (!s?.ids.size) return false;
  s.ids.clear();
  return true;
};
const feetOnScreen = (app: GameCommandApp, at: Point): Point => app.camera.toScreen(project(at.x, at.y), app.viewWidth, app.viewHeight);
const worldAt = (app: GameCommandApp, screen: Point): Point => {
  const at = app.camera.toWorld(screen, app.viewWidth, app.viewHeight);
  return unproject(at.x, at.y);
};
/** Every living tree child whose feet lie in the screen box from `a` to `b`. */
export function unitsInBox(app: GameCommandApp, a: Point, b: Point): number[] {
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x), top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
  return app.town.folk
    .filter((p) => isSprout(p) && p.health > 0 && !p.inside)
    .filter((p) => {
      const s = feetOnScreen(app, p.position);
      return s.x >= left && s.x <= right && s.y >= top && s.y <= bottom;
    })
    .map((p) => p.id);
}
/** A press on open ground with a mouse: a box may begin. */
export function startBox(town: Town, screen: Point): void {
  if (experiment('rounds')) selectionOf(town).box = { from: screen, at: screen };
}
export const boxing = (town: Town): boolean => !!selections.get(town)?.box;
export function moveBox(town: Town, screen: Point): void {
  const box = selections.get(town)?.box;
  if (box) box.at = screen;
}
/** The box let go: true when it was a box (it moved) and selected what it held; false for a plain click. */
export function endBox(app: GameCommandApp, screen: Point, add: boolean): boolean {
  const s = selectionOf(app.town), box = s.box;
  s.box = null;
  if (!box || distance(box.from, screen) <= selectRules.moved) return false;
  if (!add) s.ids.clear();
  for (const id of unitsInBox(app, box.from, screen)) s.ids.add(id);
  return true;
}
/** A click on a unit: it alone is selected, or with shift it is added or taken away. */
export function selectOne(town: Town, id: number, add: boolean): void {
  const s = selectionOf(town);
  if (!add) s.ids.clear();
  if (add && s.ids.has(id)) s.ids.delete(id);
  else s.ids.add(id);
}
/** A tap on a unit on touch: every one of its kind near it, or, on one already selected, nothing. */
export function selectKindNear(town: Town, id: number): void {
  const s = selectionOf(town), p = town.person(id);
  if (!p) return;
  if (s.ids.has(id)) {
    s.ids.clear();
    return;
  }
  const kind: UnitType = unitTypeOf(p);
  s.ids.clear();
  for (const q of town.folk)
    if (isSprout(q) && q.health > 0 && unitTypeOf(q) === kind && distance(q.position, p.position) <= selectRules.kindNear) s.ids.add(q.id);
}
/** Where a placed line faces: the way in, else away from Odin. */
function facing(town: Town, at: Point): Point {
  const area = playArea(town.world), gate = area.entries[area.way]?.gate;
  if (gate) return gate;
  const odin = odinOf(town);
  return odin ? point(at.x * 2 - odin.position.x, at.y * 2 - odin.position.y) : point(at.x + 1, at.y);
}
/** Places the selection at the screen point (`placeGroup`), or with `append` adds the point to its path. How many. */
export function placeSelection(app: GameCommandApp, screen: Point, append: boolean): number {
  const ids = selected(app.town);
  if (!ids.length) return 0;
  const at = worldAt(app, screen);
  return append ? appendPath(app.town, ids, at) : placeGroup(app.town, ids, at, facing(app.town, at));
}
/** The box being drawn, for the interface. */
export const shownBox = (town: Town): { from: Point; at: Point } | null => {
  const box = selections.get(town)?.box;
  return box && distance(box.from, box.at) > selectRules.moved ? box : null;
};
/** How many of each kind are selected, in the order of the kinds: ["4 warriors", "2 archers"]. */
export function selectedWords(town: Town): string[] {
  const counts = new Map<UnitType, number>();
  for (const id of selected(town)) {
    const p = town.person(id);
    if (p) counts.set(unitTypeOf(p), (counts.get(unitTypeOf(p)) ?? 0) + 1);
  }
  const names: Record<UnitType, [string, string]> = {
    worker: ['worker', 'workers'], warrior: ['warrior', 'warriors'], archer: ['archer', 'archers'], mage: ['mage', 'mages'], breaker: ['breaker', 'breakers'],
  };
  return (['warrior', 'breaker', 'archer', 'mage', 'worker'] as UnitType[])
    .filter((k) => counts.get(k))
    .map((k) => `${counts.get(k)} ${names[k][counts.get(k) === 1 ? 0 : 1]}`);
}
/**
 * The box being drawn (a flat sheet of gilt with a darker rim, no glow) and, with a selection, how many of each kind,
 * a small line under the top band, clear of the notices and the drawer at the foot.
 */
export function selectionHud(app: GameCommandApp & { theme: { inkAccent: Color }; touchMode: boolean }): void {
  if (!experiment('rounds')) return;
  const c = app.context, box = shownBox(app.town);
  if (box) {
    const r = new Rect(Math.min(box.from.x, box.at.x), Math.min(box.from.y, box.at.y), Math.abs(box.at.x - box.from.x), Math.abs(box.at.y - box.from.y));
    c.rect(r, { ...app.theme.inkAccent, a: 40 }, 2, { ...app.theme.inkAccent, a: 220 }, 2);
  }
  const words = selectedWords(app.town);
  if (!words.length) return;
  // Joined by " · ", which the phrase book translates part by part.
  // Under the top band (the tally, the rounds' line, a boss's bar), clear of the notices and the drawer at the foot.
  const y = topBand(app) + 2;
  edgedText(c, new Rect(0, y, app.viewWidth, 16), words.join(' · '), 12, true, Align.Center);
}
/**
 * A line drawn by a right drag (the user, 2026-12-01: "There is no feature to set a line's facing by dragging"): the press
 * is one end and the release the other; the selection forms its ranks along it, facing forward from it as drawn left to
 * right (`placeAlong`). A press that does not move places a block facing the way in, as a click does; with shift it adds
 * the spot to the path.
 */
export function startLine(town: Town, screen: Point): void {
  if (experiment('rounds') && selected(town).length) selectionOf(town).line = { from: screen, at: screen };
}
export const lining = (town: Town): boolean => !!selections.get(town)?.line;
export function moveLine(town: Town, screen: Point): void {
  const line = selections.get(town)?.line;
  if (line) line.at = screen;
}
export function endLine(app: GameCommandApp, screen: Point, append: boolean): number {
  const s = selectionOf(app.town), line = s.line;
  s.line = null;
  if (!line) return 0;
  if (append || distance(line.from, screen) <= selectRules.line) return placeSelection(app, line.from, append);
  return placeAlong(app.town, selected(app.town), worldAt(app, line.from), worldAt(app, screen));
}
/** The line being drawn as the ground marks show it: each one's place and the front. */
export function shownLine(app: GameCommandApp): ReturnType<typeof layAlong> {
  const line = selections.get(app.town)?.line;
  if (!line || distance(line.from, line.at) <= selectRules.line) return null;
  return layAlong(app.town, selected(app.town), worldAt(app, line.from), worldAt(app, line.at));
}
