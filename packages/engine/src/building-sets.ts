// The seat and fire are open at the start. Odin opens the other tools by choosing sets.
import { Structure, structureSpec } from './building-catalog';
import { belongsToFaction } from './faction';
import { hasPerk, perksOf } from './odin-perks';
import { Tool, toolStructure } from './game-tools';
import type { TownState } from './town-state';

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
export const startingStructures: readonly Structure[] = [
  Structure.Camp,
  Structure.Palisade,
  Structure.Keep,
  Structure.Castle,
  Structure.Campfire,
];
export const roads: BuildingSet = {
  id: 'roads', name: 'Roads', structures: [], tool: Tool.Road, line: 'Your tree children can lay roads from the camp.',
};
export const yards: BuildingSet = {
  id: 'yards', name: 'Resource yards', structures: [Structure.Lumberyard, Structure.Quarry],
  line: 'Build a lumberyard for wood and a quarry for stone along a finished road.',
};
/** The workbench, the smithy and the foundry serve no tree child and are in no set. */
export const buildingSets: readonly BuildingSet[] = [
  roads, yards,
  { id: 'homes', name: 'Homes', structures: [Structure.Tent, Structure.Cottage, Structure.Townhouse, Structure.Manor] },
  { id: 'stores', name: 'Stores', structures: [Structure.Storehouse, Structure.WoodStore, Structure.StoneStore] },
  { id: 'defence', name: 'Defences', structures: [Structure.Watchtower, Structure.Torch] },
  { id: 'workshops', name: 'Workshops', structures: [Structure.Sawmill, Structure.Stoneworks] },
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

/** Before Roads was a choice, roads and yards were both starting tools. The first saved choice identifies
 * those settlements, as does an existing road or yard in a game which has made no choice yet. */
export function earlierSettlement(town: TownState): boolean {
  const first = town.told.find(entry => entry.startsWith('perk:'));
  if (first) return first !== 'perk:set:roads';
  return town.network.list.some(r => belongsToFaction(r, town.controlFaction)) ||
    town.placed.some(b => yards.structures.includes(b.kind) && belongsToFaction(b, town.controlFaction));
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
