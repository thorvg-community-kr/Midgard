// The dawn's placement, with the rounds' experiment on (`raid-rounds.ts`). The user, 2026-12-01: "By day, before the
// battle starts, the horn sounds → it goes to placement. The player does not operate Odin; they can set how the units
// will act (placement, hold)." So at dawn the player does not steer Odin: the movement keys pan the view, which is free
// within the play area (and a middle drag or two fingers move it too), the left drag is the selection's box, a stake
// needs no Odin near (`inStakeReach`), and a press on a tree marks it: Odin walks to the marked trees by himself and
// gives them life in turn, each still its second. "Begin the day" ends it: the view eases back to Odin and he is the
// player's again. Transient, never saved.
import { point, project, type Point } from '../../../../packages/engine/src/geometry';
import { atDawn } from '../../../../packages/engine/src/battle-state';
import { experiment } from '../../../../packages/engine/src/experiments';
import { actOn, performAct, type OdinAct } from '../../../../packages/engine/src/odin-act';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { playArea } from '../../../../packages/engine/src/play-area';
import type { Town } from '../../../../packages/engine/src/town';
import type { GameCommandApp } from './game-commands';

export const placementRules = {
  /** Screen pixels a second the view pans by the keys. */
  pan: 700,
  /** World pixels of margin round the play area's box the view may show. */
  margin: 120,
};
/** True in the dawn's placement: Odin is not steered and the view is free. */
export const placing = (town: Town): boolean => experiment('rounds') && atDawn(town);
interface Marks {
  /** The trees marked for life, by cell, in the order they were marked. */
  trees: OdinAct[];
}
const marks = new WeakMap<Town, Marks>();
const marksOf = (town: Town): Marks => {
  let m = marks.get(town);
  if (!m) marks.set(town, (m = { trees: [] }));
  return m;
};
/** A press on a tree in placement: marked (or, marked already, unmarked). True when it was a tree he can give life. */
export function markTree(town: Town, cell: number): boolean {
  const act = actOn(town, 'tree', cell);
  if (act?.kind !== 'wake') return false;
  const m = marksOf(town), at = m.trees.findIndex((t) => t.id === cell);
  if (at >= 0) m.trees.splice(at, 1);
  else m.trees.push(act);
  return true;
}
/** The trees marked, for the ground marks. */
export const markedTrees = (town: Town): readonly Point[] => marks.get(town)?.trees.map((t) => t.at) ?? [];
/** Once a frame in placement: Odin takes up the next marked tree when he is free. Out of it the marks are let go. */
export function stepPlacement(town: Town): void {
  const m = marks.get(town);
  if (!m?.trees.length) return;
  if (!placing(town)) {
    m.trees = [];
    return;
  }
  const odin = odinOf(town);
  if (!odin || town.giving || odin.moving() || odin.ordered) return;
  while (m.trees.length) {
    const next = m.trees.shift()!, act = actOn(town, 'tree', next.id);
    if (act?.kind === 'wake' && performAct(town, act)) return;
  }
}
/** The bounds the view's middle may take in placement: the play area's box, in world pixels, with a margin. */
function viewBounds(town: Town): { left: number; right: number; top: number; bottom: number } {
  const box = playArea(town.world).box,
    corners = [point(box.left, box.top), point(box.right, box.top), point(box.left, box.bottom), point(box.right, box.bottom)].map((c) => project(c.x, c.y)),
    xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
  return { left: Math.min(...xs) - placementRules.margin, right: Math.max(...xs) + placementRules.margin, top: Math.min(...ys) - placementRules.margin, bottom: Math.max(...ys) + placementRules.margin };
}
/** Moves the view by a screen distance, kept over the play area. */
export function panView(app: GameCommandApp, dx: number, dy: number): void {
  const b = viewBounds(app.town);
  app.camera.x = Math.max(b.left, Math.min(b.right, app.camera.x + dx / app.camera.zoom));
  app.camera.y = Math.max(b.top, Math.min(b.bottom, app.camera.y + dy / app.camera.zoom));
  app.renderer.invalidatePresentation();
}
/** The view panned by the held movement keys this frame. */
export function panByKeys(app: GameCommandApp, keys: ReadonlySet<string>, elapsed: number): void {
  const has = (a: string, b: string) => Number(keys.has(a) || keys.has(b)),
    dx = has('keyd', 'arrowright') - has('keya', 'arrowleft'),
    dy = has('keys', 'arrowdown') - has('keyw', 'arrowup');
  if (dx || dy) panView(app, dx * placementRules.pan * elapsed, dy * placementRules.pan * elapsed);
}
