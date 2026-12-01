// Loads put down on the ground: a follower drops what it carries to fight, a fallen tree child leaves its load, and an
// idle unit picks a load up. One unit claims a load at a time. Not saved: a save counts every load into the shared stores.
// In a game with Odin nothing lies any more: what would be put down goes straight into the pool (`straightToOdin`), so
// loads remain only for a town without him.
import { Product, Resources } from './building-catalog';
import { packRoom, stowCargo } from './carried-resources';
import { resourceBundle } from './construction-materials';
import { itemSpec } from './equipment';
import { straightToOdin } from './odin-pouch';
import { distance, point, type Point } from './geometry';
import type { Person } from './person';
import type { GroundLoad } from './behaviour-state';
import type { TownState } from './town-state';

/** Loads of one product put down this near each other lie as one. */
const heap = 0.35;
/** A load nobody picks up is still there after this many seconds; then it rots into the ground. */
export const loadLife = 600;

/** Puts `amount` of a product down at `at`, onto a load of the same product lying there if there is one; returns that load. */
export function layLoad(town: TownState, at: Point, product: Product, amount: number): GroundLoad | null {
  // In a game with Odin nothing lies: it goes straight into the pool (`straightToOdin`).
  if (amount <= 0 || straightToOdin(town, product, amount, at)) return null;
  const behaviour = town.behaviour,
    same = behaviour.loads.find((load) => load.product === product && distance(load.at, at) <= heap);
  if (same) {
    same.amount += amount;
    same.since = town.time;
    return same;
  }
  // Each product a little apart, so that two loads put down together read as two.
  const side = behaviour.loads.filter((load) => distance(load.at, at) <= heap).length,
    spot = town.grid.nearestWalkable(point(at.x + side * 0.22, at.y + side * 0.12)),
    load = { id: behaviour.nextLoad++, at: spot, product, amount, since: town.time };
  behaviour.loads.push(load);
  return load;
}
/** Puts down everything the unit carries in its hands and its pack, where it stands. Returns how much. */
export function putDown(town: TownState, p: Person): number {
  let total = 0;
  if (p.carrying > 0) {
    layLoad(town, p.position, p.carriedProduct, p.carrying);
    total += p.carrying;
    p.carrying = 0;
  }
  p.inventory.forEach((stack, slot) => {
    const item = stack && itemSpec(stack.item);
    if (!stack || !item || item.category !== 'resource') return;
    layLoad(town, p.position, item.product, stack.quantity);
    total += stack.quantity;
    p.inventory[slot] = null;
  });
  if (total) ++town.behaviour.tally.dropped;
  return total;
}
/** How many of a load's product this unit can still take up. */
export const roomFor = (p: Person, product: Product): number => packRoom(p, product);
/** The load this unit has claimed, or null. */
export function claimOf(town: TownState, p: Person): GroundLoad | null {
  for (const [id, by] of town.behaviour.claims) if (by === p.id) return town.behaviour.loads.find((load) => load.id === id) ?? null;
  return null;
}
export function releaseClaim(town: TownState, p: Person): void {
  for (const [id, by] of town.behaviour.claims) if (by === p.id) town.behaviour.claims.delete(id);
}
/** Claims the nearest load (of `product`, if given) within `reach` of `around` that nobody else has claimed and this unit has room for. */
export function claimLoad(town: TownState, p: Person, around: Point, reach: number, product?: Product): GroundLoad | null {
  const behaviour = town.behaviour;
  if (!behaviour.loads.length || p.carrying > 0) return null;
  let best: GroundLoad | null = null,
    gap = Infinity;
  for (const load of behaviour.loads) {
    const by = behaviour.claims.get(load.id);
    if ((by !== undefined && by !== p.id) || (product !== undefined && load.product !== product) || distance(load.at, around) > reach || roomFor(p, load.product) < 1) continue;
    const d = distance(load.at, p.position);
    if (d < gap) [best, gap] = [load, d];
  }
  if (!best) return null;
  releaseClaim(town, p);
  behaviour.claims.set(best.id, p.id);
  return best;
}
/** Takes up as much of the load as the unit can carry (a tree child its one); what is left lies on. Returns how much was taken. */
export function pickUp(town: TownState, p: Person, load: GroundLoad): number {
  const behaviour = town.behaviour;
  behaviour.claims.delete(load.id);
  if (p.carrying > 0 && !stowCargo(p)) return 0;
  const taken = Math.min(load.amount, roomFor(p, load.product));
  if (taken <= 0) return 0;
  p.carriedProduct = load.product;
  p.carrying = taken;
  stowCargo(p);
  load.amount -= taken;
  if (load.amount <= 0) behaviour.loads = behaviour.loads.filter((other) => other !== load);
  ++behaviour.tally.gleaned;
  return taken;
}
/** Drops claims of units that are gone and loads that have lain too long. */
export function tidyLoads(town: TownState): void {
  const behaviour = town.behaviour;
  if (!behaviour.loads.length && !behaviour.claims.size) return;
  behaviour.loads = behaviour.loads.filter((load) => town.time - load.since < loadLife);
  for (const [id, by] of behaviour.claims)
    if (!town.person(by) || !behaviour.loads.some((load) => load.id === id)) behaviour.claims.delete(id);
}
/** Every load on the ground as one bundle of resources. */
export function loadsOnGround(town: TownState): Resources {
  const all = new Resources();
  for (const load of town.behaviour.loads) all.add(resourceBundle(load.product, load.amount));
  return all;
}
