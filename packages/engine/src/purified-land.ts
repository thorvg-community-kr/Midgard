// A purified place frees its own country: the land nearer to it than to any other place where the thought lingers,
// within a cap. The saved seals are the source of truth; a region is derived from them and from where the places stand.
import { Terrain } from './world-types';
import { sealable } from './gate-seals';
import { hostileKind } from './place-order';
import type { Point } from './geometry';
import type { WorldMap } from './world-map';

export interface PurifiedRegion extends Point {
  gate: number;
  radius: number;
  /** The other places; the border with each lies halfway. Absent on a region made by hand: a plain disc. */
  rivals?: readonly Point[];
}
/** Farthest a place's country reaches, in tiles, and the width over which it gives way at a border. */
export const purifiedReach = 34,
  borderWidth = 5;
export function regionRenewal(region: PurifiedRegion, x: number, y: number): number {
  const dx = x - region.x,
    dy = y - region.y;
  if (Math.abs(dx) >= region.radius || Math.abs(dy) >= region.radius) return 0;
  const edge =
    region.radius * (0.91 + 0.05 * Math.sin(dx * 0.39 + dy * 0.21) + 0.04 * Math.sin(dy * 0.52 - dx * 0.17));
  const own = Math.hypot(dx, dy);
  let life = Math.max(0, Math.min(1, (1 - own / edge) * 3.4));
  if (life > 0 && region.rivals)
    for (const rival of region.rivals) {
      // Half strength on the border itself, so two freed neighbours meet without a barren seam.
      life = Math.min(life, (Math.hypot(x - rival.x, y - rival.y) - own) / borderWidth + 0.5);
      if (life <= 0) return 0;
    }
  return life;
}
export function landRenewal(regions: readonly PurifiedRegion[] | undefined, x: number, y: number): number {
  if (!regions?.length) return 0;
  let life = 0;
  for (const region of regions) life = Math.max(life, regionRenewal(region, x, y));
  return life;
}
/** A place an older save purified before it was retired keeps the country it freed. */
export function purifyDungeon(map: WorldMap, gate: number): void {
  const site = map.sites[gate];
  if (!site || !hostileKind(site) || map.purifiedLand.some((r) => r.gate === gate)) return;
  const x = site.origin.x + 1,
    y = site.origin.y + 1;
  const radius = purifiedReach,
    rivals = map.sites.flatMap((other) =>
      other !== site && sealable(other) ? [{ x: other.origin.x + 1, y: other.origin.y + 1 }] : [],
    );
  const region = { gate, x, y, radius, rivals };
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
