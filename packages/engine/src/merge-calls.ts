// The calls to merge (`sprout-merge.ts`) as they stand: kept light, with no imports of the game's systems, so that
// the rules that ask (a unit's run, its step in the tick) can import it. Transient, never saved: a load forgets them.
import type { Point } from './geometry';
import type { TownState } from './town-state';
import type { UnitType } from './unit-types';

/** Four of one kind and tier called together to merge: the keeper stands at `spot`, the three on a ring round it. */
export interface MergeCall {
  kind: UnitType;
  /** The tier they merge from. */
  tier: number;
  keeper: number;
  three: number[];
  spot: Point;
  /** Where each of the three stands on the ring, in the order of `three`. */
  ring: Point[];
  calledAt: number;
  /** When all four stood in the ring, or -1 while they are still coming. */
  ringAt: number;
  /** The player's Merge: it ignores the pacing of the automatic calls. */
  byHand: boolean;
}
const calls = new WeakMap<TownState, MergeCall[]>();
/** Every call under way in this town. */
export const mergeCalls = (town: TownState): MergeCall[] => {
  let list = calls.get(town);
  if (!list) calls.set(town, (list = []));
  return list;
};
/** The call a unit is answering, if it is. */
export function callOf(town: TownState, id: number): MergeCall | undefined {
  const list = calls.get(town);
  if (!list?.length) return undefined;
  for (const call of list) if (call.keeper === id || call.three.includes(id)) return call;
  return undefined;
}
/** Where a unit answering a call stands in it. */
export function callSpot(call: MergeCall, id: number): Point {
  const i = call.three.indexOf(id);
  return i < 0 ? call.spot : call.ring[i];
}
