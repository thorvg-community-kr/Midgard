// Varieties of a kind, drawn by lot at birth as a warrior's weapon is. The user, 2026-12-03: "Like warriors, let mages
// be born as several varieties by lot: a fire/lightning mage, a water/ice mage, and a healer", then "archers are born
// by lot as either an Archer or a Bard", and later "Thor would be better as a lightning mage: add a lightning mage", so
// fire and lightning are two varieties. The variety comes from `hash01` of the world's seed and the child's id, so it
// is derived and never saved, and a load keeps it. The player toggles only the kind; the lot picks the variety.
import { equippedItem, itemSpec } from './equipment';
import { hash01 } from './numeric';
import type { Person } from './person';
import { isTreeBorn } from './sprout-rules';
import type { TownState } from './town-state';
import { unitTypeOf, type UnitType } from './unit-types';

export type MageVariety = 'fire' | 'lightning' | 'ice' | 'healer';
export type ArcherVariety = 'archer' | 'skald';
export type Variety = MageVariety | ArcherVariety;

export const varietyRules = {
  /** The lot: each variety's share of a kind's births. */
  lots: {
    mage: [['fire', 0.3], ['lightning', 0.25], ['ice', 0.25], ['healer', 0.2]],
    archer: [['archer', 0.65], ['skald', 0.35]],
  } as Partial<Record<UnitType, readonly (readonly [Variety, number])[]>>,
  // Every mage's bolt is thrown and flies (the user, 2026-12-03: "I'd like them to be thrown/flown rather than falling
  // from above. Lightning: chain / speed. Ice: debuff / icicle. Fire: damage over time (burning) / fireball"). `pace` is
  // how fast its shot flies beside an arrow (`shotFlight` in `swing.ts`).
  /** Fire: a fireball, slower in the air, that bursts over a small area and sets what it takes burning: `burn` of the
   * blow a second for `burnSeconds` (`mage-spells.ts`), a burn already on it kept at the stronger. */
  fire: { power: 1, pace: 0.8, burst: 0.8, burn: 0.25, burnSeconds: 2.5 },
  /** Lightning: the fastest shot in the game and a quicker cast (`quick`), no burst; it strikes its mark and leaps on to
   * `leaps` enemies near it by tier (first, second, third), each taking `share` of the blow (`chainStrike`'s reach). */
  lightning: { power: 0.9, pace: 2.6, quick: 1.25, leaps: [2, 3, 4], share: 0.6 },
  /** Water and ice: an icicle whose shatter is wider and chills what it takes (its pace a share of its own) by tier; a
   * further icicle on one already chilled deepens it by `deepen`, down to the tier's `floor`. With Frost bolts the ice
   * mage's chill is deeper and longer, and the other mages' bolts chill lightly. */
  ice: {
    power: 0.8, pace: 1.15, burst: 1.3, chill: [0.6, 0.5, 0.42], chillSeconds: [1.5, 2, 2.5], deepen: 0.08, floor: [0.45, 0.38, 0.3],
    mastered: { chill: 0.4, chillSeconds: 2.5 }, light: { chill: 0.75, chillSeconds: 1 },
  },
  /** The healer: a faint bolt, and on its own cooldown it mends the most wounded near it (`sprout-healing.ts`). */
  healer: { power: 0.35 },
  /** The skald: a faint shot of notes, and on its own cooldown a song that heartens those near it (`skald-song.ts`). */
  skald: { power: 0.4 },
};

/** The variety of a tree child of a kind that has them, else null (any other kind, anyone not tree-born). */
export const varietyOf = (town: TownState, p: Person): Variety | null => varietyBySeed(town.world.seed(), p);
/** The same by the world's seed alone, for the picture. */
export function varietyBySeed(seed: number, p: Person): Variety | null {
  return isTreeBorn(p) ? varietyFor(seed, p.id, unitTypeOf(p)) : null;
}
/** The variety a tree child of id `id` would have as a `kind`, else null for a kind without varieties. */
export function varietyFor(seed: number, id: number, kind: UnitType): Variety | null {
  const lots = varietyRules.lots[kind];
  if (!lots) return null;
  let roll = hash01(seed, id, 0x5a7e);
  for (const [id, share] of lots) {
    if (roll < share) return id;
    roll -= share;
  }
  return lots[lots.length - 1][0];
}
export const isHealer = (town: TownState, p: Person): boolean => varietyOf(town, p) === 'healer';
export const isSkald = (town: TownState, p: Person): boolean => varietyOf(town, p) === 'skald';

/** The share of a tree child's blow its variety strikes with. */
export function varietyPower(town: TownState, p: Person): number {
  switch (varietyOf(town, p)) {
    case 'fire': return varietyRules.fire.power;
    case 'lightning': return varietyRules.lightning.power;
    case 'ice': return varietyRules.ice.power;
    case 'healer': return varietyRules.healer.power;
    case 'skald': return varietyRules.skald.power;
    default: return 1;
  }
}
/** A value of a tier-indexed row: the first tier's, the second's, the third's. */
export const byTier = (row: readonly number[], tier: number): number => row[Math.max(0, Math.min(row.length - 1, tier - 1))];
/** How fast a shot of `p`'s flies beside an arrow: a fireball slower, an icicle a little quicker, lightning fastest. */
export function shotPace(town: TownState, p: Person): number {
  switch (varietyOf(town, p)) {
    case 'fire': return varietyRules.fire.pace;
    case 'lightning': return varietyRules.lightning.pace;
    case 'ice': return varietyRules.ice.pace;
    default: return 1;
  }
}
/** The names the player reads, by variety. */
export const varietyNames: Record<Variety, string> = {
  fire: 'Fire mage', lightning: 'Lightning mage', ice: 'Ice mage', healer: 'Healer', archer: 'Archer', skald: 'Skald',
};

// A warrior's variety is the weapon it was born with by lot (`sproutGearRules.arms` in `sprout-gear.ts`), read from what
// it holds, so a saved breaker (a warrior now) with its club is a maul warrior. The user, 2026-12-03: "let the breaker
// go in as a warrior too". A maul warrior's blow makes what it strikes reel and knocks it back, it has the old
// breaker's tier skills (Leaping slam, Rising blow) and Crushing blows is its mastery.
export type WarriorVariety = 'sword' | 'axe' | 'spear' | 'maul';
/** The weapon-born variety of a warrior, else null. An axe is held as a tool, so a warrior with no weapon bears it. */
export function warriorVarietyOf(p: Person): WarriorVariety | null {
  if (!isTreeBorn(p) || unitTypeOf(p) !== 'warrior') return null;
  switch (equippedItem(p, 'weapon')?.visual) {
    case 'sword': return 'sword';
    case 'spear': return 'spear';
    case 'mace': return 'maul';
    default: return 'axe';
  }
}
export const isMaulWarrior = (p: Person): boolean => warriorVarietyOf(p) === 'maul';
/** A warrior's variety by the line of the weapon it is born with (`sproutGearRules.arms`). */
export const armsVariety = (id: string): WarriorVariety =>
  id.includes('sword') ? 'sword' : id.includes('spear') ? 'spear' : id.includes('club') || id.includes('mace') ? 'maul' : 'axe';
/** The names the player reads, by a warrior's variety. */
export const warriorVarietyNames: Record<WarriorVariety, string> = {
  sword: 'Sword Warrior', axe: 'Axe Warrior', spear: 'Spear Warrior', maul: 'Maul Warrior',
};

// A worker's variety is the tool it holds in hand, as a warrior's is its weapon. The user, 2026-12-04: "Let's add
// varieties to the worker too: stone and wood, pickaxe and axe ... Building is common", since wood and stone were not
// gathered evenly. A woodcutter gathers only wood and a miner only stone (and ore and bones); both build, dig roads
// and fetch a site's materials. The variety is chosen at birth to keep the living workers even (`workerVarietyAt` in
// `sprout-gear.ts`) and kept as the tool in hand, so nothing new is saved.
export type WorkerVariety = 'woodcutter' | 'miner';
/** The variety of a worker by the tool in its hand: a pick makes it a miner, anything else a woodcutter; else null. */
export function workerVarietyOf(p: Person): WorkerVariety | null {
  if (!isTreeBorn(p) || unitTypeOf(p) !== 'worker') return null;
  const tool = p.inventory[p.equipment.tool1 - 1];
  return tool && itemSpec(tool.item)?.work.includes('mining') ? 'miner' : 'woodcutter';
}
/** The names the player reads, by a worker's variety. */
export const workerVarietyNames: Record<WorkerVariety, string> = { woodcutter: 'Woodcutter', miner: 'Miner' };
/** Whether `p` gathers `product` of itself (not for a site): a worker only its variety's, anyone else anything. */
export function gathersOwn(p: Person, mined: boolean): boolean {
  const variety = workerVarietyOf(p);
  return variety === null || (variety === 'miner') === mined;
}
