// A tree child carries one, so it works a tree or a rock over several trips: one unit of what the source gives a trip,
// and the source gives way with its last. A tree's trip is a share of its felling; a rock of stone's ends at its next
// fracture (the fractures are saved, so a rock is taken up again where it was left). What has been carried off a source is kept
// in memory only: a load finds it whole. Odin, clearing builders and the basalt passage take all that is left at once.
import { Product } from './building-catalog';
import { harvestAmount } from './harvest-material';
import { isTreeBorn, sproutStats } from './sprout-rules';
import type { Person } from './person';
import type { TownState } from './town-state';

/** Units of a source carried off already. */
export function takenFrom(town: TownState, cell: number, product: Product): number {
  return Math.min(harvestAmount(product) - 1, town.behaviour.taken.get(cell) ?? 0);
}
/** True when `p` takes one unit a trip from this source: a tree child gathering, not clearing a way. */
export function onePerTrip(town: TownState, p: Person, cell: number, clearing: boolean): boolean {
  // A merged unit that carries more (`sprout-merge.ts`) takes the whole source in one trip.
  return isTreeBorn(p) && (sproutStats(p)?.pack ?? 1) <= 1 && !clearing && cell !== town.world.basaltCell;
}
/** True when the trip under way takes one unit and leaves the source standing; false when it takes all that is left. */
export function partTrip(town: TownState, p: Person, cell: number, product: Product, clearing: boolean): boolean {
  return onePerTrip(town, p, cell, clearing) && takenFrom(town, cell, product) + 1 < harvestAmount(product);
}
/** A trip at a tree, an ore vein or bones ends at this share of the work (a rock of stone's at its next fracture). */
export const tripShare = (town: TownState, cell: number, product: Product): number =>
  (takenFrom(town, cell, product) + 1) / harvestAmount(product);
/** A unit carried off a source that stands on. */
export function takeOne(town: TownState, cell: number): void {
  town.behaviour.taken.set(cell, (town.behaviour.taken.get(cell) ?? 0) + 1);
}
/** The tree or the rock of a cell is gone (felled, broken, given life or cleared): the next one is whole. */
export const sourceGone = (town: TownState, cell: number): boolean => town.behaviour.taken.delete(cell);
