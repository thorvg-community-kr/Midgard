// What a tree-born game can build: the road, the seat, the campfire and the yards that gather wood and stone from the
// start, every other building in one set that opens when Odin takes its choice at a level gained.
import { Structure } from './building-catalog';
import { belongsToFaction } from './faction';
import { hasPerk, perksOf } from './odin-perks';
import type { Town } from './town';
import type { TownState } from './town-state';

export interface BuildingSet {
  id: string;
  /** What the player reads: the choice's name and the Log line "Opened: <name>: ...". */
  name: string;
  /** The buildings it opens; a home's larger tiers grow out of the tent and are listed with it. */
  structures: readonly Structure[];
  /** Sets that must have been chosen before this one is offered. */
  requires?: readonly string[];
}
/**
 * The buildings of the seat, the campfire and the yards that gather wood and stone (they still haul along a road); the
 * road is a tool and needs only the camp. The user, 2026-11-29: "The basic buildings that gather materials (stone,
 * wood) are there by default."
 */
export const startingStructures: readonly Structure[] = [
  Structure.Camp,
  Structure.Palisade,
  Structure.Keep,
  Structure.Castle,
  Structure.Campfire,
  Structure.Lumberyard,
  Structure.Quarry,
];
/** The workbench, the smithy and the foundry serve no tree child and are in no set. */
export const buildingSets: readonly BuildingSet[] = [
  { id: 'homes', name: 'Homes', structures: [Structure.Tent, Structure.Cottage, Structure.Townhouse, Structure.Manor] },
  { id: 'stores', name: 'Stores', structures: [Structure.Storehouse, Structure.WoodStore, Structure.StoneStore] },
  { id: 'defence', name: 'Defences', structures: [Structure.Watchtower, Structure.Torch] },
  { id: 'workshops', name: 'Workshops', structures: [Structure.Sawmill, Structure.Stoneworks] },
];
/** The set a building belongs to, or undefined for a starting building and one no set holds. */
export const setOf = (kind: Structure): BuildingSet | undefined =>
  buildingSets.find((set) => set.structures.includes(kind));
const chosen = (town: Town, id: string): boolean => hasPerk(town, 'set:' + id);
/**
 * Whether a set is open: chosen, or already standing in the settlement, so a tree-born game saved before the
 * sets keeps building what it had.
 */
export function setOpen(town: Town, set: BuildingSet): boolean {
  return chosen(town, set.id) ||
    town.buildings().some((b) => set.structures.includes(b.kind) && belongsToFaction(b, town.controlFaction));
}
/** Whether a tree-born game may build `kind` at all: a starting building, or one of a set that is open. */
export function structureOpen(town: Town, kind: Structure): boolean {
  if (startingStructures.includes(kind)) return true;
  const set = setOf(kind);
  return !!set && setOpen(town, set);
}
/** How many choices Odin has made, of any kind. */
export const choicesMade = (town: TownState): number => perksOf(town).length;
