// A tree child's own home. The user, 2026-11-30: "Units should act based on their own home." Nobody is assigned a home
// and nothing is saved: the standing homes' room (tent 4, cottage 8, townhouse 12, manor 16), homes in the order of
// their ids, is filled by the living tree children in the order of theirs. The home whose room a child fills is its own;
// a child beyond all the room, or with no home standing, has none.
import { Structure } from './building-catalog';
import { distance, type Point } from './geometry';
import { isPlayerBuilding } from './faction';
import type { Person } from './person';
import { isSprout, roomOfHome } from './sprouts';
import type { Building } from './town-models';
import type { TownState } from './town-state';

export const homeRules = {
  /** Tiles round its home's door within which a tree child looks first for something to gather. */
  work: 7,
  /** Tiles from its home's door within which it is home; farther, with nothing to do, it walks back. */
  back: 4,
};
/** A building that stands for the player's people: built and not fallen. */
export const standingBuilding = (town: TownState, b: Building | null | undefined): b is Building =>
  !!b && isPlayerBuilding(b) && b.faction === town.controlFaction && b.built() && b.health > 0;
export const isHome = (b: Building): boolean => roomOfHome(b.kind) > 0;

interface Filled {
  time: number;
  of: Map<number, Building>;
}
const filled = new WeakMap<TownState, Filled>();
/** Who lives where, found again at most once a tick. */
export function ownHomes(town: TownState): Map<number, Building> {
  const known = filled.get(town);
  if (known && known.time === town.time) return known.of;
  const of = new Map<number, Building>();
  const homes: Building[] = [];
  for (const b of town.placed) if (isHome(b) && standingBuilding(town, b)) homes.push(b);
  if (homes.length) {
    homes.sort((a, b) => a.id - b.id);
    const children: Person[] = [];
    for (const p of town.folk) if (isSprout(p) && p.health > 0) children.push(p);
    children.sort((a, b) => a.id - b.id);
    let home = 0,
      left = roomOfHome(homes[0].kind);
    for (const child of children) {
      while (left <= 0 && ++home < homes.length) left = roomOfHome(homes[home].kind);
      if (home >= homes.length) break;
      of.set(child.id, homes[home]);
      --left;
    }
  }
  filled.set(town, { time: town.time, of });
  return of;
}
/** The home whose room this tree child fills, or null when it has none. */
export const ownHome = (town: TownState, p: Person): Building | null => (isSprout(p) ? ownHomes(town).get(p.id) ?? null : null);

/** The nearest standing fire, otherwise the nearest standing home. Ties follow building id. */
export function refuge(town: TownState, at: Point, fireOnly = false): Building | null {
  let nearest: Building | null = null, best = Infinity;
  for (const building of town.placed) {
    const fire = building.kind === Structure.Campfire;
    if ((!fire && (fireOnly || !isHome(building))) || !standingBuilding(town, building)) continue;
    const hasFire = nearest?.kind === Structure.Campfire;
    if (!fire && hasFire) continue;
    const gap = distance(at, building.center);
    if (!nearest || (fire && !hasFire) || gap < best || (gap === best && building.id < nearest.id)) {
      nearest = building;
      best = gap;
    }
  }
  return nearest;
}
