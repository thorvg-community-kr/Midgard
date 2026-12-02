// The tent is the first home. Construction and combat earn the same sequence of choices.
import { Structure, structureSpec, isSeat } from './building-catalog';
import { belongsToFaction } from './faction';
import { hasPerk, perksOf } from './odin-perks';
import { Tool, toolStructure } from './game-tools';
import type { TownState } from './town-state';
import { experiment } from './experiments';

export interface BuildingSet {
  id: string;
  /** What the player reads: the choice's name and the Log line "Opened: <name>: ...". */
  name: string;
  /** The buildings it opens; a home's larger tiers grow out of the tent and are listed with it. */
  structures: readonly Structure[];
  /** A construction tool with no building kind. */
  tool?: Tool;
  line?: string;
  /** Sets that must have been chosen before this one is offered. */
  requires?: readonly string[];
}
export const startingStructures: readonly Structure[] = [Structure.Tent];
/** Kept in `town.told` by a game begun with Odin's fire standing (`first-fire.ts`). */
export const fireGiven = 'fire-given';
export const roads: BuildingSet = {
  id: 'roads', name: 'Roads', structures: [], tool: Tool.Road, line: 'Lay a road from a building or extend a finished road.',
};
export const yards: BuildingSet = {
  id: 'yards', name: 'Resource yards', structures: [Structure.Lumberyard, Structure.Quarry],
  line: 'Build a lumberyard for wood and a quarry for stone along a finished road.',
};
const stores: BuildingSet = { id: 'stores', name: 'Stores', structures: [Structure.Storehouse, Structure.WoodStore, Structure.StoneStore] };
const towers: readonly Structure[] = [Structure.Watchtower, Structure.Torch], walled: readonly Structure[] = [...towers, Structure.Wall];
/** With the `walls` experiment the Defences set also opens the wall, drawn as a stroke (`Tool.Wall`). */
export const defences: BuildingSet = {
  id: 'defence', name: 'Defences',
  get structures() { return experiment('walls') ? walled : towers; },
};
// The campfire is no set: Odin's fire is given, not built (`first-fire.ts`; the user, 2026-12-02: "Remove the campfire
// construction feature."). Older saves' 'perk:set:campfire' still counts as a choice made.
export const foundingSets: readonly BuildingSet[] = [roads, yards, stores];
/** The workbench, the smithy and the foundry serve no tree child and are in no set. */
export const buildingSets: readonly BuildingSet[] = [
  roads, yards,
  // No Homes set: a home grows by its window's Upgrade from the start (`home-upgrade.ts`, the user, 2026-12-02).
  stores,
  defences,
  // No Workshops: nothing is built of planks or cut stone any more (the user, 2026-12-02); an older save's
  // 'perk:set:workshops' counts as a choice made and its sawmill or stoneworks stands.
  // The user, 2026-12-02: "Let units get stronger through buildings: a training ground." (`training-ground.ts`)
  { id: 'training', name: 'Training ground', structures: [Structure.TrainingYard], line: 'A training yard, where the tree children are made stronger with wood and stone.' },
];
/** The set a building belongs to, or undefined for a starting building and one no set holds. */
export const setOf = (kind: Structure): BuildingSet | undefined =>
  buildingSets.find((set) => set.structures.includes(kind));
export function setForTool(tool: Tool): BuildingSet | undefined {
  const kind = toolStructure(tool);
  return kind === undefined ? buildingSets.find(set => set.tool === tool) : setOf(kind);
}
export const setMembers = (set: BuildingSet): string[] =>
  set.tool === Tool.Road ? ['Road'] : set.structures.map(kind => structureSpec(kind).name);
/** The building a stroke tool lays tile by tile. */
export const strokeStructure = (tool: Tool): Structure | undefined => (tool === Tool.Wall ? Structure.Wall : undefined);

/** The previous games started with a camp or took a different first choice. */
export function earlierSettlement(town: TownState): boolean {
  // A game begun with Odin's fire given (`first-fire.ts`) is a new one, whatever it has done since.
  if (town.told.includes(fireGiven)) return false;
  const first = town.told.find(entry => entry.startsWith('perk:'));
  if (first) return first !== 'perk:set:campfire';
  return town.told.some(key => key === 'road' || key === 'built:Camp' || key === 'built:Palisade' ||
    key === 'built:Keep' || key === 'built:Castle') ||
    town.placed.some(b => isSeat(b.kind) && belongsToFaction(b, town.controlFaction)) ||
    town.network.list.some(r => belongsToFaction(r, town.controlFaction));
}
/** An owned site counts too, so a save can always finish building what it started. */
export function setOpen(town: TownState, set: BuildingSet): boolean {
  if (hasPerk(town, 'set:' + set.id)) return true;
  if ((set === roads || set === yards) && earlierSettlement(town)) return true;
  return town.placed.some(b => set.structures.includes(b.kind) && belongsToFaction(b, town.controlFaction));
}
/** Whether a tree-born game may build `kind` at all: a starting building, or one of a set that is open. */
export function structureOpen(town: TownState, kind: Structure): boolean {
  if (startingStructures.includes(kind)) return true;
  const set = setOf(kind);
  return !!set && setOpen(town, set);
}
/** How many choices Odin has made, of any kind. */
export const choicesMade = (town: TownState): number => perksOf(town).length;
