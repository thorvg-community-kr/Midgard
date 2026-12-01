// The land beyond the play area, as it is seen: browned already (the living shore's own bands in `terrain-painter.ts`),
// and dim under the thought, falling toward the dusk of the one shade rule in a few flat steps that follow the rim
// as the life bands do, so there is no wall line and nothing pops. The user wrote on 2026-11-30, "Drop the other
// lands... Leave those only as stretches seen here and there; all activity is in this green area." Only land dims:
// the sea, the World Tree rising from it and the wreath on it stay as they are. What stands beyond (trees, peaks,
// rocks, halls, creatures walking in) takes the step of the ground under its foot (`beyondShade`, `world-depth.ts`),
// so a tree inside the rim keeps its colour wherever it rises over the ground beyond on screen.
import { shoreReachOf } from '../../engine/src/shore-life';
import type { Point } from '../../engine/src/geometry';
import { Layer } from '../../engine/src/world-types';
import { browOf } from '../../engine/src/brow-shape';
import { duskInk } from '../../content/src/midgard-palette';
import { groundContours } from './ground-contours';
import { RESOLUTION } from './contours';
import type { SceneNode, Shade } from './paint';
import type { TerrainMap, TileRegion } from './render-types';

export const beyondRules = {
  /**
   * Where each step begins, in the living shore's reach (1 on the rim; the green has given way to the wild land by
   * 1.06), and how dim the ground is from there: a share of the way to the dusk. The steps widen outward.
   */
  steps: [
    { reach: 1.07, dim: 0.12 },
    { reach: 1.13, dim: 0.24 },
    { reach: 1.2, dim: 0.36 },
    { reach: 1.29, dim: 0.48 },
  ],
};
/** How many steps of the dim lie under a point: 0 in play, on the rim and on water. */
export function beyondStep(map: Pick<TerrainMap, 'value' | 'camp'>, camp: Point, at: Point): number {
  const reach = map.camp ? shoreReachOf(map, at.x, at.y) : shoreReachOf({ camp: () => camp }, at.x, at.y);
  if (reach < beyondRules.steps[0].reach || map.value(Layer.Land, at) < 0) return 0;
  let step = 0;
  while (step < beyondRules.steps.length && reach >= beyondRules.steps[step].reach) ++step;
  return step;
}
const shades: Shade[] = [];
/** The dim of what stands on ground `step` steps beyond: exactly the ground's own, so it stands in it unchanged. */
export function beyondShade(step: number): Shade | undefined {
  if (step <= 0) return undefined;
  return (shades[step] ??= { tone: duskInk, strength: Math.round(255 * beyondRules.steps[step - 1].dim) });
}
/**
 * Lays the steps on the ground of a map whose play area lies round `camp`, in tile coordinates (an iso layer). Each
 * step is one flat outline over everything beyond its reach, as dark as takes the ground from the step before to its
 * own dim, so the steps laid over each other give exactly `dim`. Drawn once; nothing here changes with the day.
 */
export function paintBeyond(layer: SceneNode, map: TerrainMap, camp: Point, area?: TileRegion): void {
  const contour = groundContours(map, area);
  let before = 0;
  for (const { reach, dim } of beyondRules.steps) {
    const alpha = Math.round(255 * (1 - (1 - dim) / (1 - before)));
    before = dim;
    const shape = contour(`beyond:${browOf(map) ? 'brow:' : ''}${camp.x},${camp.y}:${reach}`, (i, j) =>
      Math.min(map.sample(Layer.Land, i, j), shoreReachOf(map.camp ? map : { camp: () => camp }, i / RESOLUTION, j / RESOLUTION) - reach));
    if (!shape.commands.length) continue;
    layer.add(shape.fill(duskInk[0], duskInk[1], duskInk[2], alpha));
  }
}
