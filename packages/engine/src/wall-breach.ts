// Walls and the horde (the `walls` experiment): a raider goes round a wall where a way round is near and otherwise
// stands at it and tears it down (`WalkGrid.tolls`). Nothing here is saved.
import { Structure } from './building-catalog';
import { distance, lerp, type Point } from './geometry';
import type { Monster } from './person';
import type { Building } from './town-models';
import type { TownState } from './town-state';

export const wallRules = {
  /** A tile of wall is thin: a raider's blow on it counts this many times what it counts on another building. */
  frailty: 4,
  /** Tiles ahead along its way within which a raider finds the wall it must tear down. */
  probe: 0.9,
  /** Seconds a raider tearing at a wall keeps its way without searching it again. */
  hold: 1.5,
};
const byCell = new WeakMap<TownState, { revision: bigint; walls: Map<number, Building> }>();
/** The standing wall on a cell of the map, or null. */
export function wallAtCell(town: TownState, cell: number): Building | null {
  let known = byCell.get(town);
  if (!known || known.revision !== town.walkRevision) {
    const walls = new Map<number, Building>(), width = town.world.width();
    for (const b of town.placed)
      if (b.kind === Structure.Wall && b.built() && b.health > 0) walls.set(Math.floor(b.center.y) * width + Math.floor(b.center.x), b);
    byCell.set(town, (known = { revision: town.walkRevision, walls }));
  }
  const wall = known.walls.get(cell);
  return wall && wall.health > 0 && town.building(wall.id) === wall ? wall : null;
}
/** The wall across a raider's way within `probe` tiles, or null. */
export function wallInWay(town: TownState, beast: Monster): Building | null {
  const grid = town.grid, to = beast.path[0];
  if (!grid.tolls || !to) return null;
  const gap = distance(beast.position, to),
    probe = gap > wallRules.probe ? lerp(beast.position, to, wallRules.probe / gap) : to,
    cell = grid.tollAlong(beast.position, probe);
  return cell >= 0 ? wallAtCell(town, cell) : null;
}
const breaches = new WeakMap<Monster, { wall: number; revision: bigint; until: number }>();
export function noteBreach(town: TownState, beast: Monster, wall: Building): void {
  breaches.set(beast, { wall: wall.id, revision: town.walkRevision, until: town.time + wallRules.hold });
}
/** The wall a raider is tearing down now, while it stands. */
export function breachedWall(town: TownState, beast: Monster): Building | null {
  const breach = breaches.get(beast);
  if (!breach || breach.revision !== town.walkRevision || town.time >= breach.until) return null;
  return town.building(breach.wall) ?? null;
}
/** A raider tearing at a wall keeps its way: it searches again only once the wall is down or it has stopped. */
export const breaching = (town: TownState, beast: Monster): boolean => !!breachedWall(town, beast);
/** True when a wall stands between `a` and `b` on the creatures' ground (a blow of theirs does not reach through). */
export function wallBetween(town: TownState, a: Point, b: Point): boolean {
  const grid = town.home.open;
  return !!grid?.tolls && grid.tollAlong(a, b) >= 0;
}
