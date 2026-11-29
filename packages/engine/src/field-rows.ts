// A field of an older save stays as it was left: nobody farms. What the ground shows of it is read from here.
import { centroid, distance, normalized, point, sub, type Point } from './geometry';
export enum CropStage { Tilling, Sowing, Watering, Tending, Harvesting }
type CropState = { cropProgress?: number; tilled?: number };
export const cropStage = (field: CropState): CropStage =>
  Math.floor(field.cropProgress ?? field.tilled ?? 1);
/** Rows run along the longest edge; tilling advances across them from one side. */
export function fieldRows(outline: readonly Point[]): { along: Point; across: Point; center: Point; reach: number } {
  let along = point(1, 0),
    longest = 0;
  for (let i = 0; i < outline.length; i++) {
    const edge = sub(outline[(i + 1) % outline.length], outline[i]),
      size = Math.hypot(edge.x, edge.y);
    if (size > longest) {
      longest = size;
      along = normalized(edge);
    }
  }
  const center = centroid(outline as Point[]);
  let reach = 0;
  for (const p of outline) reach = Math.max(reach, distance(p, center));
  return { along, across: point(-along.y, along.x), center, reach };
}
