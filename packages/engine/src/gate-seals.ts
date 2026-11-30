import type { TownState } from './town-state';
import { hostileKind } from './place-order';
import { odinOf } from './odin-identity';
import type { Dungeon } from './world-types';

/** Floors a party must clear, one delve each, before a gate closes for good. */
export const sealFloors = 3;
export enum Saga {
  Playing,
  /** Odin has fallen: the run is over. */
  Fallen,
  /** The campaign's last boss, Surtr, has fallen (`campaign-steps.ts`): the run is won. */
  Won,
}
/** Kept in `town.told` once the campaign is won, so a won run loads won. */
export const sagaWon = 'saga-won';
/** A hostile place still in the game. Every one is retired (`settlePlaces`), so nothing is: kept for what an older save holds. */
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
/**
 * The run is over when Odin falls: the user wrote on 2026-11-30, "For now, the game ends when Odin dies." With the
 * campaign in steps (an experiment) it can also be won: Surtr felled on the last day.
 */
export function sagaState(town: TownState): Saga {
  const odin = odinOf(town);
  // Won first: Odin struck down after Surtr's fall (in the moment before the ending) does not undo it.
  if (town.told.includes(sagaWon)) return Saga.Won;
  return odin && odin.downedAt >= 0 ? Saga.Fallen : Saga.Playing;
}
/** True once the run is over, fallen or won: the world stands and the sheet tells it. */
export const runOver = (town: TownState): boolean => sagaState(town) !== Saga.Playing;
