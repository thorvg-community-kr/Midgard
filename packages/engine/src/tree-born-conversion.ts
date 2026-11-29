// There is one kind of game: Odin and his tree children (the user, 2026-11-29: "Remove the resident system
// completely. From now on we go with the small units system."). A town that still holds residents (an old save, a
// map from the map editor) is turned into that game where it stands, deterministically and with nothing new saved.
import { backpackSize, addInventory, itemSpec } from './equipment';
import { firstPeopleDeed, firstSproutDeed, odinOf } from './odin-identity';
import { restoreBand } from './odin-band';
import { Activity, Person, Race, Role } from './person';
import { isTreeBorn } from './sprout-rules';
import { giveBirthGear } from './sprout-gear';
import { settleSprout, sproutName, treeSpecies } from './sprouts';
import { unitCalling } from './unit-types';
import type { Town } from './town';

/**
 * What a resident carried of the land stays with the tree child in its place; its gear goes, since a tree child holds
 * what its kind is born with (`giveBirthGear`).
 */
function keepLoad(from: Person, into: Person): void {
  for (const stack of from.inventory.slice(0, backpackSize))
    if (stack && itemSpec(stack.item)?.category === 'resource') addInventory(into, stack.item, stack.quantity);
  if (from.carrying > 0) {
    into.carrying = from.carrying;
    into.carriedProduct = from.carriedProduct;
  }
}
/** A tree child where the resident stood, with its id, so whatever named the resident names it. */
function treeChildOf(town: Town, p: Person): Person {
  const at = town.grid.nearestWalkable(p.inside || p.crossingDoorway() ? p.entrance : p.position),
    child = new Person(p.id, sproutName(), Role.Resident, unitCalling(p.calling), Race.TreeBorn, p.look, at);
  child.faction = town.controlFaction;
  child.loot = treeSpecies(town.world, Math.floor(at.x), Math.floor(at.y), 0);
  settleSprout(town, child);
  // A posted line stays posted: the band is read back off who holds.
  child.holding = p.holding && p.health > 0 && p.downedAt < 0;
  keepLoad(p, child);
  giveBirthGear(town, child);
  return child;
}
/**
 * Every living resident of the player's settlement becomes a tree child where it stands, its type by its calling; one
 * who lies fallen stands up as one. The dead, guests and the people of other villages go. Residents-only state goes
 * with them: homes and beds, needs, wages, prayer and promised altar births, training, breakdowns. Buildings, roads,
 * the map, the places purified and Odin with his level stay. Returns how many tree children took residents' places.
 */
export function becomeTreeBorn(town: Town): number {
  const odin = odinOf(town);
  if (!odin || town.controlFaction !== 0) return 0;
  const residents = town.folk.some((p) => p !== odin && !isTreeBorn(p));
  if (!residents && !town.told.includes(firstPeopleDeed)) return 0;
  let made = 0;
  const kept: Person[] = [];
  for (const p of town.folk) {
    if (p === odin || isTreeBorn(p)) kept.push(p);
    else if (p.faction === town.controlFaction && p.role === Role.Resident && p.health > -0.5 && p.activity !== Activity.Leaving) {
      kept.push(treeChildOf(town, p));
      ++made;
    }
  }
  town.folk = kept;
  town.neutralSettlements = [];
  town.parties = [];
  for (const b of town.placed) {
    b.devotionDueDay = -1;
    if (b.owner >= 0 && !town.person(b.owner)) b.owner = -1;
  }
  town.told = town.told.filter((key) => key !== firstPeopleDeed);
  // The first tree children are made: the World Tree's first leaf stays and the guide does not explain them again.
  if (made && !town.told.includes(firstSproutDeed)) town.told.push(firstSproutDeed);
  // His purse was wages; it is spent mana now (`odin-mana.ts`), so he comes into the new game with all of it.
  odin.purse = 0;
  town.recount();
  restoreBand(town);
  ++town.changes;
  return made;
}
