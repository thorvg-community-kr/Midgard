// A sealed dungeon restores dry ground in its own district. The saved seals are the source of truth.
import { Terrain } from './world-types';
import { sealable } from './gate-seals';
import type { Point } from './geometry';
import type { WorldMap } from './world-map';

export interface PurifiedRegion extends Point {
  gate: number;
  radius: number;
}
export function regionRenewal(region: PurifiedRegion, x: number, y: number): number {
  const dx = x - region.x,
    dy = y - region.y;
  if (Math.abs(dx) >= region.radius || Math.abs(dy) >= region.radius) return 0;
  const edge =
    region.radius * (0.91 + 0.05 * Math.sin(dx * 0.39 + dy * 0.21) + 0.04 * Math.sin(dy * 0.52 - dx * 0.17));
  return Math.max(0, Math.min(1, (1 - Math.hypot(dx, dy) / edge) * 3.4));
}
export function landRenewal(regions: readonly PurifiedRegion[] | undefined, x: number, y: number): number {
  if (!regions?.length) return 0;
  let life = 0;
  for (const region of regions) life = Math.max(life, regionRenewal(region, x, y));
  return life;
}
export function purifyDungeon(map: WorldMap, gate: number): void {
  const site = map.sites[gate];
  if (!site || !sealable(site) || map.purifiedLand.some((r) => r.gate === gate)) return;
  const x = site.origin.x + 1,
    y = site.origin.y + 1;
  let radius = 16;
  for (const other of map.sites) {
    if (other === site || !sealable(other)) continue;
    radius = Math.min(radius, Math.hypot(other.origin.x + 1 - x, other.origin.y + 1 - y) * 0.5);
  }
  const region = { gate, x, y, radius };
  map.restoredSoil = [...map.purifiedLand, region].sort((a, b) => a.gate - b.gate);
  // Change only barren walkable soil. Keep every road, resource, shoreline and mountain.
  for (let j = Math.max(0, Math.floor(y - radius)); j < Math.min(map.height(), y + radius); j++)
    for (let i = Math.max(0, Math.floor(x - radius)); i < Math.min(map.width(), x + radius); i++) {
      const tile = map.at(i, j);
      if (
        (tile.terrain === Terrain.Ash || tile.terrain === Terrain.Frost) &&
        regionRenewal(region, i + 0.5, j + 0.5) > 0.22
      )
        tile.terrain = Terrain.Meadow;
    }
}
