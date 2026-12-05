// Translated from src/game/mining.h.
import { contains, Footprint, point, segmentDistance, type Outline, type Point } from './geometry';
import { hash01, f32 as f } from './numeric';
import { DungeonKind, Terrain, isWater, unsafeGround } from './world-types';
import type { WorldMap } from './world-map';
import { boneRelief, foundingBasinRadius, landShift } from './first-land';
import { placeOn } from './place-order';
import { browInside, browOf } from './brow-shape';
export const collectSeconds = 0.65,
  stonePerRock = 3;
export const position = (x: number, y: number): Point => point(f(x + f(0.5)), f(y + f(0.55)));
export const size = (map: WorldMap, x: number, y: number): number =>
  map.basaltCell === y * map.width() + x ? 20 : f(6 + f(hash01(map.seed(), x, y, 61) * 7));
const neighbors = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
/** On small islands the outer folds can fall entirely in the sea. One rib lies in the cave's open approach. */
function caveRib(map: WorldMap, x: number, y: number, basin: number): boolean {
  const cave = map.dungeons()[0];
  if (cave?.kind !== DungeonKind.Cave) return false;
  const doorX = cave.origin.x + 1, doorY = cave.origin.y + 2;
  if (Math.abs(doorX - x) > 1 || y < doorY || y > doorY + 1) return false;
  const home = map.start();
  // Each of the first three sites shares an edge with the reachable doorstep. Leave the entrance clear when possible.
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, 0]]) {
    const tx = doorX + dx, ty = doorY + dy;
    if (!map.inside(tx, ty) || Math.hypot(tx - home.x, ty - home.y) <= basin) continue;
    const tile = map.at(tx, ty);
    if (!isWater(tile.terrain) && !unsafeGround(tile.terrain) && placeOn(map.dungeons(), tile) < 0) return tx === x && ty === y;
  }
  return false;
}
/** Loose ribs first surface beyond the founding ridges, then follow the body's exposed folds. */
export function boneBed(map: WorldMap, x: number, y: number): boolean {
  const tile = map.at(x, y), giant = map.giant();
  if (!map.hasRegions() || !giant || tile.wild || tile.trees || tile.miningStage || placeOn(map.dungeons(), tile) >= 0) return false;
  const start = map.start(), d2 = (x - start.x) ** 2 + (y - start.y) ** 2;
  const basin = foundingBasinRadius(map.width(), map.height());
  if (d2 <= basin * basin) return false;
  if (Math.min(map.width(), map.height()) < 96 && caveRib(map, x, y, basin)) return true;
  if (tile.terrain !== Terrain.Grass && tile.terrain !== Terrain.Meadow && tile.terrain !== Terrain.Sand) return false;
  const outskirts = d2 <= (basin + 9) ** 2, spacing = outskirts ? 6 : 4;
  const bx = Math.floor(x / spacing), by = Math.floor(y / spacing);
  const slot = Math.floor(hash01(map.seed(), bx, by, 932) * spacing * spacing);
  if (slot !== (y % spacing) * spacing + x % spacing) return false;
  const p = position(x, y);
  if (giant.covers(p) || map.volcano()?.covers(p)) return false;
  // Map 4's lane is kept clear of rib beds: they lie only out past its rim.
  const brow = browOf(map);
  if (brow?.stage && browInside(brow, p.x, p.y).inside > -1.5) return false;
  if (outskirts) return true;
  const u = p.x / map.width(), v = p.y / map.height();
  return boneRelief(u - v, u + v - 1, landShift(map.seed())) > .12;
}
/** Exposed rock near a distant peak can carry iron. The founding shore supplies ordinary stone. */
export function ironBearingRock(map: WorldMap, x: number, y: number): boolean {
  if (map.at(x, y).terrain !== Terrain.Rock || hash01(map.seed(), x, y, 63) >= 0.22) return false;
  const camp = map.start();
  if ((x - camp.x) ** 2 + (y - camp.y) ** 2 < 16 * 16) return false;
  return neighbors.some(([dx, dy]) => {
    if (!map.inside(x + dx, y + dy)) return false;
    const terrain = map.at(x + dx, y + dy).terrain;
    return terrain === Terrain.Mountain || terrain === Terrain.Ice || terrain === Terrain.Frost;
  });
}
export function deposit(map: WorldMap, x: number, y: number): boolean {
  if (!map.inside(x, y)) return false;
  const tile = map.at(x, y);
  if (tile.quarried) return false;
  if (map.basaltCell === y * map.width() + x) return true;
  if (boneBed(map, x, y)) return true;
  if (tile.terrain === Terrain.Rock) {
    const rank = hash01(map.seed(), x, y, 60);
    if (rank >= f(0.55)) return false;
    if (tile.miningStage || ironBearingRock(map, x, y)) return true;
    // Keep the isolated boulders and the lowest-ranked outcrops in a bank of rock.
    // Compare the geology even after a neighbour is mined, so the vacant ground stays vacant.
    for (const [dx, dy] of neighbors) {
      const nx = x + dx, ny = y + dy;
      if (!map.inside(nx, ny) || map.at(nx, ny).terrain !== Terrain.Rock) continue;
      const other = hash01(map.seed(), nx, ny, 60);
      if (other < rank || (other === rank && (dy < 0 || dx < 0))) return false;
    }
    return true;
  }
  // Veins are exposed where snow or ash meets another kind of ground. The middle of a lane stays clear.
  if ((tile.terrain !== Terrain.Frost && tile.terrain !== Terrain.Ash) || tile.wild || tile.trees || placeOn(map.dungeons(), tile) >= 0)
    return false;
  if (hash01(map.seed(), x, y, 62) >= (tile.terrain === Terrain.Frost ? 0.24 : 0.16)) return false;
  return neighbors.some(([dx, dy]) => {
    if (!map.inside(x + dx, y + dy)) return false;
    const other = map.at(x + dx, y + dy).terrain;
    return other !== tile.terrain && !isWater(other);
  });
}

/** Foundations cover all deposits. Cultivated ground clears the loose bones within its outline. */
export function coverDeposits(map: WorldMap, plot: Footprint | Outline): void {
  const corners = plot instanceof Footprint ? plot.corners() : plot;
  if (!corners.length) return;
  const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
  const right = Math.min(map.width() - 1, Math.floor(Math.max(...xs)));
  const bottom = Math.min(map.height() - 1, Math.floor(Math.max(...ys)));
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= bottom; ++y)
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= right; ++x) {
      const at = position(x, y);
      const covered = plot instanceof Footprint ? plot.contains(at) : boneBed(map, x, y) && contains(plot, at);
      if (!covered || !deposit(map, x, y)) continue;
      map.at(x, y).quarried = true;
      map.setMiningStage(y * map.width() + x, 0);
    }
}

/** Clear surface stone and bones rooted within the surveyed road, including bends and end caps. */
export function coverRoadDeposits(map: WorldMap, line: readonly Point[], halfWidth: number): void {
  for (let i = 1; i < line.length; ++i) {
    const a = line[i - 1], b = line[i];
    const left = Math.max(0, Math.floor(Math.min(a.x, b.x) - halfWidth));
    const right = Math.min(map.width() - 1, Math.floor(Math.max(a.x, b.x) + halfWidth));
    const top = Math.max(0, Math.floor(Math.min(a.y, b.y) - halfWidth));
    const bottom = Math.min(map.height() - 1, Math.floor(Math.max(a.y, b.y) + halfWidth));
    for (let y = top; y <= bottom; ++y) {
      for (let x = left; x <= right; ++x) {
        const tile = map.at(x, y);
        if ((tile.terrain === Terrain.Rock || boneBed(map, x, y)) && y * map.width() + x !== map.basaltCell &&
            deposit(map, x, y) && segmentDistance(position(x, y), a, b) <= halfWidth) {
          tile.quarried = true;
          map.setMiningStage(y * map.width() + x, 0);
        }
      }
    }
  }
}
