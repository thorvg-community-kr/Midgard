// The user's proposal (2026-12-01, the `arena` experiment with `shoreDesign.mode` 'bottom'): "on the earlier map, just
// block the lower left with mountains, and put it at the bottom." The founding shore keeps the shape the generator gave
// it (no strand over the sea, no crag laid on a rim); the horde comes by its lowest way on the screen, and every other
// way is closed by mountain raised in the generator's own fields (a ridge swelling over the gap with the world's own
// noise, joined to the ridges either side, stone outcropping at its inner foot), so it reads as one worn range of Ymir's
// brows rather than a patch. The tiles are read again as the generator reads them, only where they change; done again
// on a load it finds one way and changes nothing.
import { point, type Point } from './geometry';
import { forgetPlayArea, playArea } from './play-area';
import { setBottomWay } from './brow-shape';
import { Layer } from './world-types';
import { fractalNoise, wildTrees, type WorldMap } from './world-map';

const clamp01 = (k: number): number => Math.max(0, Math.min(1, k));
const smooth = (k: number): number => { const t = clamp01(k); return t * t * (3 - 2 * t); };
export const bottomWayRules = {
  /** How far round a closed way's rim the ridge swells, in tiles, at the first try; each further try reaches farther. */
  reach: 3,
  grow: 1.5,
  tries: 4,
  /** Stone at the ridge's inner foot: within this many tiles inside the rim. */
  scree: 2.5,
};
/** Raises the ridge over the rims `rims` (tile middles) within `reach`, and stone at their foot inside `inside`. */
function raise(map: WorldMap, rims: Point[], inside: Uint8Array, reach: number): void {
  const W = map.width(), H = map.height(), stride = W * 2 + 1, seed = map.seed(), far = reach + bottomWayRules.scree + 1;
  const xs = rims.map((p) => p.x), ys = rims.map((p) => p.y),
    left = Math.max(0, Math.floor(Math.min(...xs) - far)), right = Math.min(W, Math.ceil(Math.max(...xs) + far)),
    top = Math.max(0, Math.floor(Math.min(...ys) - far)), bottom = Math.min(H, Math.ceil(Math.max(...ys) + far));
  const near = (x: number, y: number): number => Math.min(...rims.map((p) => Math.hypot(p.x - x, p.y - y)));
  for (let j = top * 2; j <= bottom * 2; ++j)
    for (let i = left * 2; i <= right * 2; ++i) {
      const x = i / 2, y = j / 2, k = j * stride + i, d = near(x, y), cx = Math.min(W - 1, Math.floor(x)), cy = Math.min(H - 1, Math.floor(y)),
        within = !!inside[cy * W + cx], n = fractalNoise((seed + 9301) >>> 0, x * 0.13, y * 0.13);
      if (!within) {
        // The ridge: highest over the gap, falling away over `reach` with the world's grain.
        const swell = 1 - smooth((d - reach * (0.45 + 0.3 * n)) / (reach * 0.6));
        if (swell <= 0) continue;
        map.layers[Layer.Ridge][k] = Math.max(map.layers[Layer.Ridge][k], -0.2 + (0.34 + 0.12 * n) * swell);
        map.layers[Layer.Land][k] = Math.max(map.layers[Layer.Land][k], 0.24 * swell);
        map.layers[Layer.Elevation][k] = Math.max(map.layers[Layer.Elevation][k], 0.5 + 0.25 * swell);
      } else {
        // Scree at its foot inside: stone outcrops where the grain lifts the ground.
        const foot = 1 - smooth((d - bottomWayRules.scree) / 1.2), lift = fractalNoise((seed + 9311) >>> 0, x * 0.35, y * 0.35);
        if (foot <= 0 || lift < 0.52) continue;
        map.layers[Layer.Elevation][k] = Math.max(map.layers[Layer.Elevation][k], 0.6 + 0.3 * foot * (lift - 0.4) / 0.6);
      }
    }
  // The tiles read again as the generator reads them, where the land has changed under them.
  for (let y = top; y < bottom; ++y)
    for (let x = left; x < right; ++x) {
      const tile = map.at(x, y), now = map.terrainAt(point(x + 0.5, y + 0.5));
      if (now === tile.terrain) continue;
      tile.terrain = now;
      tile.trees = tile.wild = wildTrees(map, x, y);
      tile.quarried = false;
    }
}
/** Keeps the generated shore with its lowest way open and every other way closed by mountain. */
export function layBottomWay(map: WorldMap): void {
  setBottomWay(map);
  forgetPlayArea(map);
  for (let attempt = 0; attempt < bottomWayRules.tries; ++attempt) {
    const area = playArea(map);
    if (area.entries.length <= 1) return;
    const W = area.width, reach = bottomWayRules.reach + attempt * bottomWayRules.grow;
    area.entries.forEach((entry, k) => {
      if (k !== area.way) raise(map, entry.rim.map((cell) => point((cell % W) + 0.5, Math.floor(cell / W) + 0.5)), area.inside, reach);
    });
    forgetPlayArea(map);
  }
}
