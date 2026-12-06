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
  sweep?: boolean;
  chain?: boolean;
  heal?: boolean;
  /** Units of resources it carries at once (a merged unit's tier); absent is one. */
  pack?: number;
  /** Whether Odin has chosen an upgrade for this kind of unit. */
  trained?: boolean;
  /** A bow's or a staff's reach is this many times its own (`units:reach`, "Longer reach"); absent is one. */
  reach?: number;
  /** The share of a quick raider's dodging its shots overcome (`units:aim`, "Keen eye", `shot-evasion.ts`). */
  aim?: number;
  /** Its blows come this many times as often (its kind's "Quick" card); absent is one. */
  quick?: number;
}
/** What Odin's own choices add to him: each a factor on his own number, but `reach`, tiles added to his own acts. */
export interface OdinBoost {
  health: number;
  blow: number;
  pace: number;
  work: number;
  reach: number;
  /** Tiles added to his spear's reach. */
  spear: number;
  /** His swings quicken by this factor (the Rune of Attack Speed). */
  quick?: number;
}
export const sproutCombatRules = {
  /** The five-health scout against which the weapons were set. Stream health is in siegeRaids. */
  scoutHealth: 5,
  rangedHits: 3,
  /** Blows of a wooden weapon that fell the scout, by weapon (`weaponHits`): set so that a lone tier-1 warrior fells a
   * plain grunt in about the same time whatever it holds (2026-12-06); a sword's quicker blows hit lighter. */
  swordHits: 2.1,
  axeHits: 1.55,
  spearHits: 1.85,
  maceHits: 1.3,
  meleeHits: 3,
  swordSpeed: 1.5,
  /** A club's or a maul's blows come slower: its knock-back made it too strong (the user, 2026-12-05). */
  maceSpeed: 0.8,
  axeCritChance: 0.25,
  axeCritDamage: 1.5,
  spearReach: 1.5,
  clubPush: 0.5 * 1.5,
  shieldDamage: 0.5,
  /** A healer's mend (`sprout-healing.ts`): the share of health it gives back, to the most wounded below `below` within
   * `reach`, `most` of them a cast (one more a tier past the first), every `interval` seconds; Odin takes `odin` of it.
   * Mending light gives `trained` times as much and one more. */
  heal: { share: 0.14, below: 0.8, reach: 3.4, interval: 4, most: 2, odin: 0.25, trained: 1.4 },
};
/** Blows of a wooden weapon of `visual` that fell the scout (`sproutCombatRules`); 0 for one not set against it. */
export function weaponHits(visual: string | null | undefined, warrior: boolean): number {
  const r = sproutCombatRules;
  return visual === 'sword' ? r.swordHits : visual === 'bow' || visual === 'staff' ? r.rangedHits
    : visual === 'spear' ? r.spearHits : visual === 'mace' ? r.maceHits : visual === 'axe' && warrior ? r.axeHits : 0;
}
/** Gathering only, not building or roads (the user, 2026-12-05: "the workers seem to gather resources far too fast
 * (especially the ones fully levelled up)"): a tree child fells and mines at `pace` of its work, and a merged one's work
 * at felling and mining is `tier` times a first tier's in place of `mergeRules.work`: a little under the three or nine
 * it was made of, since it carries that many in one trip. */
/** The enemy's shots reach `enemyOver` times the first bow (`rankRules.spitReach`); "Longer reach" closes that gap for
 * Odin's bows and staffs in `levels` even steps, so at its last they reach as far, a staff by the same factor (the user,
 * 2026-12-05: "through a range upgrade card, after upgrading to level 3, equal to the enemy"). */
export const rangeRules = { enemyOver: 1.5, levels: 3 };
/** A merged tree child's work, by tier, at building and roads (`mergeRules.work`). */
export const tierWork = [1, 1, 3, 9];
export const gatherRules = { pace: 0.75, tier: [1, 1, 2.5, 6] };
export const sproutRules = {
  /** A tree gives one unit, and one more for every "One more from each tree" Odin has chosen, up to this (it was 5:
   * with armies of thirty a tree of five filled a day's losses in one press). */
  mostPerTree: 3,
  /** Room for the tree-born with no home standing. Small armies where every child counts (2026-12-03; it was 10, a tent
   * 5 and 100 at most): about 30 by day 9. */
  campRoom: 8,
  /** Room each home adds; nobody is assigned to one. A tent 3, and each step a home is upgraded by hand three more
   * (`home-upgrade.ts`; the user, 2026-12-03: "tent → +3, and the upgrade too"); an older save's grown homes count by
   * these numbers. */
  homeRoom: { tent: 3, cottage: 6, townhouse: 9, manor: 12 },
  /** Room never grows past this. */
  // 50 since 2026-12-06 (the user: "put in a population cap, at 50"); there was none from 2026-12-05.
  mostRoom: 50,
  /** Places of room a tree child takes by its tier (index 1 to 3). */
  tierPlaces: [1, 1, 1, 1],
  /** The shares of the tree-born the player can have follow Odin. */
  shares: [0, 0.25, 0.5, 0.75, 1],
  /** How near Odin must stand to a tree to give it life, and how long he holds his spear to it. */
  giveReach: 1.5,
  giveSeconds: 1,
  /** Presses that give a tree life while mashing, one paling step each; and the least gap between two that count. */
  // Eight presses give a tree life (the user, 2026-12-02: "make it take more taps to create units").
  giveSteps: 8,
  mashGap: 0.12,
  /** Seconds a giving let go is kept for the next press before the tree eases back. */
  keepSeconds: 0.8,
  /** Odin learns from every kill a tree-born makes within this many tiles of him. */
  odinLearns: 14,
  /** Levels' worth of experience a purified place gives Odin. */
  purifiedLevels: 2,
  /** Seconds Odin lies struck down before he rises at a fire, a home or the spot where he fell. */
  odinReturns: 6,
  /**
   * Workers' tools give them a light fallback blow. Fighters' weapon profiles scale this row for their roles.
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
/**
 * A merged tree child's tier (`sprout-merge.ts`), or the tier it was born at (`bornTier` in `sprouts.ts`), kept in
 * `Person.level`: 1 to `tierRules.most`, whether or not the `merge` experiment is on (that switch is the merging only).
 * Each tier past the first quickens its blows by `speed` and widens their area as `picks` choices of its weapon's area would (`blow-area.ts`): none, since a wider blow made a merged unit worth far
 * more than the four it was made from.
 */
export const tierRules = { most: 3, speed: 0.1, picks: 0 };
export const sproutTier = (p: Person): number =>
  isTreeBorn(p) ? Math.max(1, Math.min(tierRules.most, Math.trunc(p.level) || 1)) : 1;
