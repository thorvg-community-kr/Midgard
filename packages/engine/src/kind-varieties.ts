// Varieties of a kind, drawn by lot at birth as a warrior's weapon is. The user, 2026-12-03: "Like warriors, let mages
// be born as several varieties by lot: a fire/lightning mage, a water/ice mage, and a healer", then "archers are born
// by lot as either an Archer or a Bard", and later "Thor would be better as a lightning mage: add a lightning mage", so
// fire and lightning are two varieties. The variety comes from `hash01` of the world's seed and the child's id, so it
// is derived and never saved, and a load keeps it. The player toggles only the kind; the lot picks the variety.
import { equippedItem } from './equipment';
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
  /** Fire: the strongest bolt, bursting as every mage's does. */
  fire: { power: 1.3 },
  /** Lightning: no burst; a crisp strike on its mark that leaps on to `leaps` enemies near it, each taking `share` of
   * the blow (`chainStrike`'s reach). */
  lightning: { power: 1.1, leaps: 2, share: 0.6 },
  /** Water and ice: a weaker bolt whose burst is wider and chills what it takes (its pace a share of its own). With
   * Frost bolts the ice mage's chill is deeper and longer, and the other mages' bolts chill lightly. */
  ice: { power: 0.8, burst: 1.3, chill: 0.6, chillSeconds: 1.5, mastered: { chill: 0.4, chillSeconds: 2.5 }, light: { chill: 0.75, chillSeconds: 1 } },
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
