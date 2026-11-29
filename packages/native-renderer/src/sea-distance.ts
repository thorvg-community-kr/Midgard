// How far each tile is from the land, over open sea: one chamfer pass each way over the map. The World Tree's
// wreath lays its branches along the coast by it.
import { point } from '../../engine/src/geometry';
import { inArea, type RealmArea } from '../../engine/src/realm-layout';
import { Terrain } from '../../engine/src/world-types';
import type { WorldMap } from '../../engine/src/world-map';

/** Tiles to the nearest land, counting the gate square as open sea (a raised world beyond a gate is no coast). */
export function seaDistance(map: WorldMap, realm: RealmArea | null): Float32Array {
  const w = map.width(),
    h = map.height(),
    d = new Float32Array(w * h);
  for (let y = 0; y < h; ++y)
    for (let x = 0; x < w; ++x)
      d[y * w + x] = map.at(x, y).terrain === Terrain.Sea || inArea(realm, point(x + 0.5, y + 0.5)) ? 1e6 : 0;
  const diagonal = Math.SQRT2,
    relax = (i: number, j: number, cost: number) => {
      if (d[j] + cost < d[i]) d[i] = d[j] + cost;
    };
  for (let y = 0; y < h; ++y)
    for (let x = 0; x < w; ++x) {
      const i = y * w + x;
      if (x) relax(i, i - 1, 1);
      if (y) relax(i, i - w, 1);
      if (x && y) relax(i, i - w - 1, diagonal);
      if (y && x < w - 1) relax(i, i - w + 1, diagonal);
    }
  for (let y = h - 1; y >= 0; --y)
    for (let x = w - 1; x >= 0; --x) {
      const i = y * w + x;
      if (x < w - 1) relax(i, i + 1, 1);
      if (y < h - 1) relax(i, i + w, 1);
      if (x < w - 1 && y < h - 1) relax(i, i + w + 1, diagonal);
      if (y < h - 1 && x) relax(i, i + w - 1, diagonal);
    }
  return d;
}
