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
  /** With the rounds on, the last tree child has fallen in a battle and Odin stands alone (`stepAlone` in
   * `raid-rounds.ts`): the run is over. */
  Alone,
}
/** Kept in `town.told` once the campaign is won, so a won run loads won. */
export const sagaWon = 'saga-won';
/** Kept in `town.told` once Odin stands alone in a battle, so a save made in that moment loads over. */
export const sagaAlone = 'saga-alone';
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
 * campaign in steps (an experiment) it can also be won: Surtr felled on the last day. With the rounds on it is also
 * over when Odin is left alone in a battle (the user, 2026-12-01: "Then let's say it is the end when Odin is left alone
 * during the battle. 'The failure of human prosperity'").
 */
export function sagaState(town: TownState): Saga {
  const odin = odinOf(town);
  // Won first: Odin struck down after Surtr's fall (in the moment before the ending) does not undo it.
  if (town.told.includes(sagaWon)) return Saga.Won;
  // Only Odin's fall ends a run: the user, 2026-12-02, "It's fine if all the units die; just make it end when Odin
  // dies." An older save's `saga-alone` entry is ignored, so such a run plays on.
  return odin && odin.downedAt >= 0 ? Saga.Fallen : Saga.Playing;
}
/** True once the run is over, fallen, alone or won: the world stands and the sheet tells it. */
export const runOver = (town: TownState): boolean => sagaState(town) !== Saga.Playing;
