// The dawn's placement, with the rounds' experiment on (`raid-rounds.ts`). The user, 2026-12-01: "By day, before the
// battle starts, the horn sounds → it goes to placement. The player does not operate Odin; they can set how the units
// will act (placement, hold)." So at dawn the player does not steer Odin: the movement keys pan the view, which is free
// within the play area (and a middle drag or two fingers move it too), the left drag is the selection's box and a stake
// needs no Odin near (`inStakeReach`). A tree is given life only while a press is held on it ("unit creation only
// happens while the button is kept pushed"): Odin walks to it by himself, and a press kept down goes on to the nearest
// next tree (`nearestLifeTree`). "Begin the day" ends it: the view eases back to Odin and he is the player's again.
// Transient, never saved.
import { distance, point, project } from '../../../../packages/engine/src/geometry';
import { canGiveLife } from '../../../../packages/engine/src/sprouts';
import { atDawn } from '../../../../packages/engine/src/battle-state';
import { experiment } from '../../../../packages/engine/src/experiments';
import { actOn, type OdinAct } from '../../../../packages/engine/src/odin-act';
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
/** Tiles round Odin within which a held Give life goes on to the next tree. */
export const lifeChain = 6;
/** The nearest tree round Odin he can give life now, as the act; null for none within `lifeChain`. */
export function nearestLifeTree(town: Town): OdinAct | null {
  const odin = odinOf(town);
  if (!odin) return null;
  const map = town.world, width = map.width();
  let best: OdinAct | null = null, gap = Infinity;
  for (let y = Math.max(0, Math.floor(odin.position.y - lifeChain)); y <= Math.min(map.height() - 1, odin.position.y + lifeChain); ++y)
    for (let x = Math.max(0, Math.floor(odin.position.x - lifeChain)); x <= Math.min(width - 1, odin.position.x + lifeChain); ++x) {
      if (!map.at(x, y).trees || !canGiveLife(town, y * width + x)) continue;
      const act = actOn(town, 'tree', y * width + x);
      if (act?.kind !== 'wake') continue;
      const d = distance(act.at, odin.position);
      if (d < gap && d <= lifeChain) [best, gap] = [act, d];
    }
  return best;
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
