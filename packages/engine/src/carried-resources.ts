import { Product } from './building-catalog';
import { addInventory, backpackSize, carryBonus, itemSpec, productItem } from './equipment';
import type { Person } from './person';
import { isTreeBorn, sproutStats } from './sprout-rules';

/** Kilograms a resident carries before a trip to storage is due, without a pack basket. */
export const carryCapacity = 30;
/** From this weight a resident walks slower, down to `burdenedPace` at capacity; without a pack basket. */
export const burdenStart = 15;
const strengthCapacity = 3;
/** What this resident carries before a trip to storage is due. */
const sproutCarry = (person: Person, share: number): number | null => {
  const sprout = sproutStats(person);
  // What it holds and wears does not count against what it gathers.
  return sprout && (sprout.carries + carryBonus(person)) * share + gearWeight(person);
};
function gearWeight(person: Person): number {
  let weight = 0;
  for (const stack of person.inventory) {
    const item = stack && itemSpec(stack.item);
    if (item && item.category !== 'resource') weight += item.weight * stack.quantity;
  }
  return weight;
}
export const carryLimit = (person: Person): number => sproutCarry(person, 1) ?? carryCapacity + carryBonus(person) + person.birthStrength * strengthCapacity;
/** The weight from which this resident walks slower. */
export const burdenFrom = (person: Person): number => sproutCarry(person, 0.5) ?? burdenStart + carryBonus(person) + person.birthStrength * strengthCapacity;
export const burdenedPace = 0.6;
/**
 * A tree child's pack is counted in units of resources, whatever they weigh (gear does not count). The user,
 * 2026-11-29: "Units' packs: limit them to one (so that once they have gathered a resource, they carry it)". Odin
 * carries nothing of his own: his pouch is the settlement's stores (`odin-pouch.ts`).
 */
export const packRules = { sprout: 1 };
/** The units of resources this one carries at most, or null for anyone whose pack is weighed. */
export function packLimit(person: Person): number | null {
  return isTreeBorn(person) ? packRules.sprout * (sproutStats(person)?.pack ?? 1) : null;
}
/** Units of resources in the hands and the pack. */
export const carriedCount = (person: Person): number => Math.max(0, person.carrying) + packTotal(person);
/** True when a counted pack holds all it can: a tree child with its one. */
export function packFull(person: Person): boolean {
  const limit = packLimit(person);
  return limit !== null && carriedCount(person) >= limit;
}
/** How many units of `product` this one can still take up. */
export function packRoom(person: Person, product: Product): number {
  const limit = packLimit(person);
  if (limit !== null) return Math.max(0, limit - carriedCount(person));
  const weight = productItem(product)?.weight ?? 1;
  return Math.max(0, Math.floor((carryLimit(person) - carriedWeight(person)) / Math.max(0.001, weight) + 1e-6));
}
/** True when one more harvest still fits after what is held now (a resident's three more kilograms). */
export function roomForMore(person: Person): boolean {
  const limit = packLimit(person);
  return limit !== null ? carriedCount(person) < limit : carriedWeight(person) + 3 <= carryLimit(person);
}
/** Residents this close can pass resources hand to hand. */
export const handoverReach = 1.4;
/** How far a builder looks for a resident who already carries what the site lacks. */
export const handoverSearch = 18;

export function packAmount(person: Person, product: Product): number {
  let amount = 0;
  for (const stack of person.inventory)
    if (stack && itemSpec(stack.item)?.category === 'resource' && itemSpec(stack.item)!.product === product)
      amount += stack.quantity;
  return amount;
}
export function packTotal(person: Person): number {
  let amount = 0;
  for (const stack of person.inventory)
    if (stack && itemSpec(stack.item)?.category === 'resource') amount += stack.quantity;
  return amount;
}
/** Everything in the pack and the hands, in kilograms. */
export function carriedWeight(person: Person): number {
  let weight = person.carrying > 0 ? person.carrying * (productItem(person.carriedProduct)?.weight ?? 1) : 0;
  // What lies past the pack in Odin's inventory (an older save's stock) weighs nothing: he is a god.
  for (let i = 0, end = Math.min(backpackSize, person.inventory.length); i < end; ++i) {
    const stack = person.inventory[i];
    if (stack) weight += (itemSpec(stack.item)?.weight ?? 0) * stack.quantity;
  }
  return Math.round(weight * 10) / 10;
}
/** The share of walking speed left to this resident under `weight` kilograms. */
export function paceUnder(person: Person, weight: number): number {
  const over = weight - burdenFrom(person);
  return over <= 0 ? 1 : Math.max(burdenedPace, 1 - ((1 - burdenedPace) * over) / (carryCapacity - burdenStart));
}
export const burdenPace = (person: Person): number => paceUnder(person, carriedWeight(person));
export const heldAmount = (person: Person, product: Product): number =>
  packAmount(person, product) + (person.carriedProduct === product ? person.carrying : 0);
/**
 * Hands to pack. Fails when the load is over capacity, which is the cue to visit storage. A tree child's one stays in
 * its hands, so that it is seen carried.
 */
export function stowCargo(person: Person): boolean {
  const item = productItem(person.carriedProduct),
    limit = packLimit(person);
  if (!item || person.carrying <= 0 || isTreeBorn(person)) return false;
  if (limit !== null ? carriedCount(person) > limit : carriedWeight(person) > carryLimit(person)) return false;
  if (!addInventory(person, item.id, person.carrying)) return false;
  person.carrying = 0;
  return true;
}
/** Removes up to `count` units of a product from the pack and returns how many came out. */
export function drawFromPack(person: Person, product: Product, count: number): number {
  let taken = 0;
  for (let slot = 0; slot < person.inventory.length && taken < count; ++slot) {
    const stack = person.inventory[slot],
      item = stack && itemSpec(stack.item);
    if (!stack || !item || item.category !== 'resource' || item.product !== product) continue;
    const part = Math.min(stack.quantity, count - taken);
    stack.quantity -= part;
    taken += part;
    if (!stack.quantity) person.inventory[slot] = null;
  }
  return taken;
}
/** Takes from the hands first, then the pack. */
export function takeHeld(person: Person, product: Product, count: number): number {
  let taken = 0;
  if (person.carriedProduct === product && person.carrying > 0) {
    taken = Math.min(person.carrying, count);
    person.carrying -= taken;
  }
  return taken + drawFromPack(person, product, count - taken);
}
