// The kinds of tree child Odin can give life to. The user, 2026-11-29: "Odin's ability: set it to worker, warrior,
// archer, mage and so on, and when he makes units, those units are made (workers use tools well, gather wood and other
// resources faster and do the seat's work well; warriors get a random spear, axe or sword plus a shield; ...), made
// according to the button Odin toggles." A type stays with its unit through the saved `Person.calling`; the toggle is
// transient (a load toggles workers again).
import { Calling, type Person } from './person';
import { isTreeBorn, sproutRules, type SproutStats } from './sprout-rules';
import type { TownState } from './town-state';
// What each kind is born holding is `sproutGearRules.arms` in `sprout-gear.ts`.

export type UnitType = 'worker' | 'warrior' | 'archer' | 'mage' | 'breaker';
export const meleeUnitTypes: readonly UnitType[] = ['warrior', 'breaker'];
export interface UnitTypeSpec {
  id: UnitType;
  /** The saved calling that keeps the type. */
  calling: Calling;
  name: string;
  /** Its own numbers over the one row of a tree child. */
  stats: Partial<SproutStats>;
}
export const unitTypes: readonly UnitTypeSpec[] = [
  // Workers use tools well: what a tool gives over bare hands counts half again, and their own hands are quicker.
  { id: 'worker', calling: Calling.Settler, name: 'Worker', stats: { work: 0.3, tools: 1.5 } },
  { id: 'warrior', calling: Calling.Warrior, name: 'Warrior', stats: { health: 0.5 } },
  { id: 'archer', calling: Calling.Ranger, name: 'Archer', stats: {} },
  { id: 'mage', calling: Calling.Mage, name: 'Mage', stats: {} },
  // A club crushes: what it strikes is staggered (`strikeOf`).
  { id: 'breaker', calling: Calling.Traveller, name: 'Breaker', stats: { health: 0.45 } },
];
export const unitType = (id: UnitType): UnitTypeSpec => unitTypes.find((type) => type.id === id)!;
/** The type of a tree child, read from its calling; anything else is a worker. */
export const unitTypeOf = (p: Person): UnitType => unitTypes.find((type) => type.calling === p.calling)?.id ?? 'worker';
/** A calling that keeps a type, else the worker's. */
export const typeCalling = (calling: Calling): Calling =>
  unitTypes.some((type) => type.calling === calling) ? calling : Calling.Settler;
/**
 * The kind a resident becomes when an old game turns tree-born (`tree-born-conversion.ts`): a warrior, a ranger (an
 * archer) and a mage keep theirs; every other calling, a traveller's too, is a worker's.
 */
export const unitCalling = (calling: Calling): Calling =>
  calling === Calling.Warrior || calling === Calling.Ranger || calling === Calling.Mage ? calling : Calling.Settler;
export const isFighterType = (p: Person): boolean => isTreeBorn(p) && unitTypeOf(p) !== 'worker';

// The toggle: what the next tree is given life as. Not saved.
const toggles = new WeakMap<TownState, UnitType>();
export const toggledType = (town: TownState): UnitType => toggles.get(town) ?? 'worker';
export function toggleType(town: TownState, id: UnitType): void {
  toggles.set(town, id);
}

/** A type's own row over the one row of a tree child. */
export const typeStats = (id: UnitType): SproutStats => ({ ...sproutRules.unit, ...unitType(id).stats });
