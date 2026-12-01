// The free view of the formation tool (`formation-tool.ts`). The user first had the whole dawn's placement take Odin's
// keys, then wrote on 2026-12-02: "In the rounds' preparation phase... let me control Odin directly, the same as in
// battle... just when I press the Formation button it goes to a free view → placing." So only while the formation tool
// is open the movement keys pan the view, which is free within the play area (a middle drag or two fingers move it
// too), and Odin stands; closing it eases the view back to him. A press kept down on a tree goes on to the nearest next
// tree (`nearestLifeTree`). Transient, never saved.
import { distance, point, project } from '../../../../packages/engine/src/geometry';
import { canGiveLife } from '../../../../packages/engine/src/sprouts';
import { formationOpen } from './formation-tool';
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
/** True while the formation tool is open: Odin is not steered and the view is free. */
export const placing = (town: Town): boolean => formationOpen(town);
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
