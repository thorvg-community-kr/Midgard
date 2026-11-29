import type { TownState } from './town-state';
import { seatFallen } from './gate-progression';
import { hostileKind } from './place-order';
import type { Dungeon } from './world-types';

/** Floors a party must clear, one delve each, before a gate closes for good. */
export const sealFloors = 3;
export enum Saga {
  Playing,
  Victory,
  Defeat,
}
/** One of the four places of the thought in the game: hostile, and not retired from an older world. */
export const sealable = (site: Dungeon): boolean => hostileKind(site) && !site.retired;
export function gateSealed(town: TownState, dungeon: number): boolean {
  const site = town.world.dungeons()[dungeon];
  return !!site && sealable(site) && (town.depth[dungeon] ?? 0) >= sealFloors;
}
export function sealProgress(town: TownState): { sealed: number; total: number } {
  let sealed = 0,
    total = 0;
  town.world.dungeons().forEach((site, index) => {
    if (!sealable(site)) return;
    ++total;
    if (gateSealed(town, index)) ++sealed;
  });
  return { sealed, total };
}
export function sagaState(town: TownState): Saga {
  // Odin cannot die and his people are many: the game is lost when the seat falls to a raid, and won like any other.
  if (seatFallen(town)) return Saga.Defeat;
  const { sealed, total } = sealProgress(town);
  return total > 0 && sealed === total ? Saga.Victory : Saga.Playing;
}
