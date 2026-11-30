// How large a monster stands. Beside residents every kind keeps the size it was drawn at; beside tree children,
// a third of a resident's height, the plain ones stand about a tree child's size and the ranks grow from there
// (the user, 2026-11-29: "The enemy units seem too big at the start. It would be better if the enemies started
// from the units' size at first (by default)."). Derived each time, never saved.
import { MonsterRank } from './combat-events';
import type { Monster, Person } from './person';
import { isTreeBorn } from './sprout-rules';
import type { TownState } from './town-state';
import { DungeonKind } from './world-types';
import { lairKind } from './town-monsters';
import { isChampion } from './monster-ranks';
import { bossRules, isBoss } from './boss-raids';
import { siegeRaids } from './raid-progression';
import { campaignSize } from './campaign-steps';

/**
 * Each kind's size among tree children, against its size among residents. A plain one then stands: a rime hound
 * about one and a half tree children long and lower than one, a rime dead about a tree child's height, the swarm
 * kinds (creeper, flitter) a little smaller, and the wide giant about twice a tree child. A brute, a swarmer and a
 * stalker keep their rank's own scale on top of this; a guardian, a fragment of Ymir, keeps its full size.
 */
export const thoughtSize: Readonly<Record<DungeonKind, number>> = {
  [DungeonKind.Cave]: 0.72,
  [DungeonKind.Crypt]: 0.7,
  [DungeonKind.Portal]: 0.62,
  [DungeonKind.Ruin]: 0.84,
  [DungeonKind.GiantHall]: 0.6,
  [DungeonKind.Return]: 0.62,
};
/** How much nearer to a tree child than to a resident a monster stands to bite it: the child is that much smaller. */
export const sproutFront = 0.73;

/** The size of a monster of `lair`'s kind and `rank`, in a game of tree children or not. */
export function kindSize(treeBorn: boolean, lair: DungeonKind | undefined, rank: MonsterRank | undefined): number {
  if (!treeBorn || rank === MonsterRank.Guardian || rank === MonsterRank.Den) return 1;
  return thoughtSize[lair ?? DungeonKind.Ruin] ?? 1;
}

/** Whether the town is a game of tree children, asked once a tick for a whole horde. */
export function sizedForSprouts(town: TownState): boolean {
  // A town drawn with no people (a stub of the renderer's) is no game of tree children.
  return !!town.folk;
}
/** How large this monster stands against its kind's drawing beside residents: 1 there, less among tree children. */
export function monsterSize(town: TownState, beast: Monster): number {
  if (beast.animal !== null && beast.animal !== undefined) return 1;
  if (!sizedForSprouts(town)) return 1;
  return (campaignSize(town, beast) ?? kindSize(true, lairKind(town.world, beast), beast.rank)) * (isChampion(beast) ? siegeRaids.championSize : isBoss(beast) ? bossRules.size : 1);
}
/** The share of the usual distance a monster keeps from whoever it bites. */
export const frontOf = (person: Person): number => (isTreeBorn(person) ? sproutFront : 1);
