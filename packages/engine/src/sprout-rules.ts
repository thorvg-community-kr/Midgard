// The numbers of the tree-born. A leaf module: the person, equipment and pack rules read it, so it imports no values.
import type { Person } from './person';

/** The one row of a tree child's own numbers. Everything more comes from what it holds and wears. */
export interface SproutStats {
  /** Share of a first-level resident's health. */
  health: number;
  /** A bare-handed blow; a weapon, or a work tool held as one, adds `gear` of its attack number. */
  blow: number;
  /** The share of a held item's attack number a tree child's blow gains. */
  gear: number;
  /** Share of a resident's pace. */
  pace: number;
  /** Work done a second with bare hands, at any work; a tool adds what it gives over a resident's bare hands. */
  work: number;
  /** Kilograms before a trip to the store is due; a pack basket adds its own. */
  carries: number;
  /** The share of what a tool gives over bare hands that this unit gets from it: a worker uses tools well. */
  tools: number;
}
/** What Odin's own choices add to him: each a factor on his own number, but `reach`, tiles added to his own acts. */
export interface OdinBoost {
  health: number;
  blow: number;
  pace: number;
  work: number;
  reach: number;
}
export const sproutRules = {
  /** A tree gives one unit, and one more for every "One more from each tree" Odin has chosen, up to this. */
  mostPerTree: 5,
  /** Room for the tree-born with nothing but the camp. */
  campRoom: 12,
  /** Room each home adds; nobody is assigned to one. */
  homeRoom: { tent: 4, cottage: 8, townhouse: 12, manor: 16 },
  /** Room each place purified adds. */
  purifiedRoom: 8,
  mostRoom: 160,
  /** The shares of the tree-born the player can have follow Odin. */
  shares: [0, 0.25, 0.5, 0.75, 1],
  /** How near Odin must stand to a tree to give it life, and how long he holds his spear to it. */
  giveReach: 1.5,
  giveSeconds: 1,
  /** Odin learns from every kill a tree-born makes within this many tiles of him. */
  odinLearns: 14,
  /** Levels' worth of experience a purified place gives Odin. */
  purifiedLevels: 2,
  /** Seconds Odin lies struck down before he stands again at the seat. */
  odinReturns: 6,
  /**
   * Resident's bare hands 0.4 and blow 1: a tree child is weak at everything until it is handed something. Its blows are
   * light (the user: "in the first fight it should take four units hitting about three times each to bring down one
   * enemy"): a first raider (health 5) takes 20 bare-handed blows, 12 with a wooden tool or weapon, 8 with a stone one
   * and 6 with an iron one.
   */
  unit: { health: 0.4, blow: 0.25, gear: 0.2, pace: 1, work: 0.2, carries: 15, tools: 1 } as SproutStats,
};
/** `Race.TreeBorn` as a number: this module stays a leaf. */
const treeBorn = 3;
export const isTreeBorn = (p: Person): boolean => (p.race as number) === treeBorn;
/** The numbers of a tree child (its type's and Odin's choices', once settled), or null for anyone else. */
export function sproutStats(p: Person): SproutStats | null {
  return isTreeBorn(p) ? (p.unitStats ?? sproutRules.unit) : null;
}
