// A wall is drawn as a stroke, like a road, and staked a tile at a time: a palisade one tile thick whose tiles touch
// side to side, so nothing slips through between them (the `walls` experiment).
import { Structure, structureSpec, Resources } from './building-catalog';
import { point, type Point } from './geometry';
import type { Check } from './town-models';
import type { Town } from './town';

export const wallStrokeRules = {
  /** Tiles one stroke may stake at most. */
  most: 24,
};
/** The tiles a stroke through `points` crosses, each touching the last side to side, in order, without repeats. */
export function wallTiles(points: readonly Point[], most = wallStrokeRules.most): Point[] {
  const tiles: Point[] = [], seen = new Set<string>();
  const take = (x: number, y: number): boolean => {
    const key = x + ',' + y;
    if (!seen.has(key)) {
      seen.add(key);
      tiles.push(point(x, y));
    }
    return tiles.length < most;
  };
  if (!points.length) return tiles;
  let x = Math.floor(points[0].x), y = Math.floor(points[0].y);
  take(x, y);
  for (let i = 1; i < points.length; ++i) {
    const a = points[i - 1], b = points[i], endX = Math.floor(b.x), endY = Math.floor(b.y);
    const dx = b.x - a.x, dy = b.y - a.y, stepX = Math.sign(dx), stepY = Math.sign(dy);
    x = Math.floor(a.x);
    y = Math.floor(a.y);
    for (let guard = 0; (x !== endX || y !== endY) && guard < 512; ++guard) {
      const crossX = x === endX ? Infinity : ((stepX > 0 ? x + 1 : x) - a.x) / dx;
      const crossY = y === endY ? Infinity : ((stepY > 0 ? y + 1 : y) - a.y) / dy;
      // Through a corner the stroke steps one way and then the other, so the tiles still touch side to side.
      if (crossX <= crossY) x += stepX;
      else y += stepY;
      if (!take(x, y)) return tiles;
    }
  }
  return tiles;
}
export const tileCentre = (tile: Point): Point => point(tile.x + 0.5, tile.y + 0.5);
export interface WallPlan {
  /** The tiles that can be staked, and those that cannot (built on, water, a road). */
  tiles: Point[];
  refused: Point[];
  cost: Resources;
  /** Why the first refused tile is refused; empty when all can be staked. */
  problem: string;
}
export function planWall(town: Town, points: readonly Point[]): WallPlan {
  const plan: WallPlan = { tiles: [], refused: [], cost: new Resources(), problem: '' };
  for (const tile of wallTiles(points)) {
    const check: Check = town.canPlace(Structure.Wall, tileCentre(tile), 0);
    if (check.ok) {
      plan.tiles.push(tile);
      plan.cost.add(structureSpec(Structure.Wall).cost);
    } else {
      plan.refused.push(tile);
      plan.problem ||= check.reason;
    }
  }
  return plan;
}
/** Stakes every tile of the stroke that can be staked; the ids of the new sites. */
export function stakeWall(town: Town, points: readonly Point[]): number[] {
  const ids: number[] = [];
  for (const tile of planWall(town, points).tiles)
    if (town.place(Structure.Wall, tileCentre(tile), 0)) ids.push(town.buildings().at(-1)!.id);
  return ids;
}
