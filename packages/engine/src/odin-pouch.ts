// Odin and every store share the existing provisions ledger.
import { Product } from './building-catalog';
import { runeLevel } from './odin-runes';
import { drawFromPack } from './carried-resources';
import { resourceAmount, resourceBundle } from './construction-materials';
import { attackReach, itemSpec } from './equipment';
import { distance, type Point } from './geometry';
import { odinOf } from './odin-identity';
import { perkCount } from './odin-perks';
import { Activity, type Person } from './person';
import { isTreeBorn } from './sprout-rules';
import type { Town } from './town';
import type { TownState } from './town-state';

export const drawRules = {
  /**
   * Odin draws in what lies within his spear's own reach at first (the user, 2026-11-30: "The absorbing range is too
   * wide now. At first about Odin's attack range, the spear's; upgrades widen it gradually."); `reach` stands in only
   * while he holds nothing. Within it loads fly into the pool, a tree child's one is given to him and a builder
   * receives from him.
   */
  reach: 1.5,
  /**
   * Tiles within which a tree child hands its one to Odin and a builder receives from him. Wider than what he draws off
   * the ground, or everyone who gives and takes would have to crowd onto him.
   */
  hand: 3,
  /** Tiles each "Odin's pull" (`odin:pull` in `odin-perks.ts`) adds, and how often it can be chosen. */
  step: 0.5,
  picks: 6,
  /** Seconds a move is remembered for the picture. */
  shown: 2,
};
/** How far round him Odin draws in resources now. */
export function drawReach(town: TownState): number {
  const odin = odinOf(town);
  return (odin ? attackReach(odin) : drawRules.reach) + drawRules.step * Math.min(drawRules.picks, runeLevel(town, 'rune:gather'));
}
/** How near a tree child must come to give Odin its one or to receive from him. */
export const handReach = (town: TownState): number => Math.max(drawRules.hand, drawReach(town));
/** The existing provisions ledger has no village id in the save. */
export const pooledStores = -1;

/** Collapse the player's old camp stocks into the saved provisions exactly once. Keep their codec records. */
export function gatherOldStores(town: TownState): void {
  for (const village of town.villages) {
    if (village.faction !== town.controlFaction || village.stock.empty()) continue;
    town.provisions.stock.add(village.stock);
    village.stock.subtract(village.stock);
  }
}
/** How much of a product the pool holds: the stores the dock and the inventory show. */
export const poolAmount = (town: Town, product: Product): number => resourceAmount(town.stock(pooledStores), product);
/** Puts `count` into the pool, which has no limit; returns how many went in. The count rises over him when it arrives. */
export function intoPool(town: Town, product: Product, count: number): number {
  const put = Math.max(0, count);
  // No change of the map: the walk grid is not asked to look again for a delivery.
  if (put > 0) town.reserves(pooledStores).add(resourceBundle(product, put));
  return put;
}
/** Takes up to `count` of a product out of the pool; returns how many came. */
export function fromPool(town: Town, product: Product, count: number): number {
  const stock = town.reserves(pooledStores),
    taken = Math.max(0, Math.min(count, resourceAmount(stock, product)));
  if (taken > 0) stock.subtract(resourceBundle(product, taken));
  return taken;
}
/**
 * Resources go straight to Odin (the user, 2026-12-02: "And make the resources go straight to Odin."): what a tree
 * child gathers, what Odin fells or mines and what is put down on the ground goes into the pool at once from `from`,
 * however far he stands. True when it went (a game with Odin); else the caller keeps it.
 */
export function straightToOdin(town: TownState, product: Product, count: number, from: Point): boolean {
  if (count <= 0 || !odinOf(town)) return false;
  const put = intoPool(town as unknown as Town, product, count);
  if (put > 0) notePoolMove(town, 'into', product, from, put);
  return true;
}
/** Everything `p` holds of resources, hands and pack, goes straight to Odin. False outside a game with him. */
export function emptyIntoPool(town: TownState, p: Person): boolean {
  if (!odinOf(town)) return false;
  if (p.carrying > 0) straightToOdin(town, p.carriedProduct, p.carrying, p.position);
  p.carrying = 0;
  for (const stack of p.inventory) {
    const item = stack && itemSpec(stack.item);
    if (stack && item?.category === 'resource' && stack.quantity > 0) straightToOdin(town, item.product, drawFromPack(p, item.product, stack.quantity), p.position);
  }
  return true;
}
export function notePoolMove(town: TownState, kind: 'into' | 'give' | 'store', product: Product, from: Point, count: number, to?: number): void {
  const behaviour = town.behaviour;
  behaviour.poolMoves.push({ serial: behaviour.nextPoolMove++, kind, product, from: { ...from }, to, at: town.time, count });
}
/** Odin, when he can take and give: on his feet and out in the land. */
export function odinAtHand(town: Town): Person | null {
  const odin = odinOf(town);
  return odin && odin.health > 0 && odin.downedAt < 0 && !odin.inside ? odin : null;
}
/**
 * True when Odin is nearer to `p` than the store whose door is `door` (or there is none): the tiles to the edge of his
 * reach against the tiles to the door, both straight, on the same land. A cheap estimate of the walk, asked once a
 * decision: no path search.
 */
export function odinNearer(town: Town, p: Person, door: Point | null): boolean {
  const odin = odinAtHand(town);
  if (!odin || !town.grid.sharesLand(p.position, odin.position)) return false;
  if (!door) return true;
  return Math.max(0, distance(p.position, odin.position) - handReach(town)) < distance(p.position, door);
}
/** Odin's hands into the pool: he never walks to the stores. */
export function stowOdin(town: Town, odin: Person): void {
  if (odin.carrying <= 0) return;
  intoPool(town, odin.carriedProduct, odin.carrying);
  odin.carrying = 0;
}
const supplying = (p: Person): boolean =>
  p.task === Activity.Building ||
  p.task === Activity.Roadwork ||
  p.activity === Activity.Collecting ||
  p.activity === Activity.DeliveringMaterials ||
  p.activity === Activity.FetchingMaterials;
/** A tree child's one goes to Odin: on its way with it to be put in, or of his band, not fighting nor building. */
const gives = (town: Town, p: Person): boolean =>
  isTreeBorn(p) &&
  p.health > 0 &&
  p.carrying > 0 &&
  (p.activity === Activity.Hauling || (town.band.has(p.id) && p.activity !== Activity.Fighting && !supplying(p)));
/**
 * Once a tick: what an older save left in Odin's pack goes into the pool; every load lying within his reach flies in,
 * and so does the one a tree child carries home when it comes within it; a builder who came to him receives.
 */
export function drawToOdin(town: Town): void {
  const behaviour = town.behaviour;
  if (behaviour.poolMoves.length && town.time - behaviour.poolMoves[0].at > drawRules.shown)
    behaviour.poolMoves = behaviour.poolMoves.filter((move) => town.time - move.at <= drawRules.shown);
  const odin = odinAtHand(town);
  if (!odin) return;
  if (odin.carrying > 0 && !supplying(odin)) stowOdin(town, odin);
  for (const stack of odin.inventory) {
    const item = stack && itemSpec(stack.item);
    if (!stack || item?.category !== 'resource') continue;
    if (stack.quantity > 0) intoPool(town, item.product, drawFromPack(odin, item.product, stack.quantity));
  }
  const reach = drawReach(town);
  if (behaviour.loads.length) {
    let gone = false;
    for (const load of behaviour.loads) {
      if (distance(load.at, odin.position) > reach) continue;
      const put = intoPool(town, load.product, load.amount);
      if (put <= 0) continue;
      notePoolMove(town, 'into', load.product, load.at, put);
      load.amount -= put;
      gone ||= load.amount <= 0;
    }
    if (gone) {
      behaviour.loads = behaviour.loads.filter((load) => load.amount > 0);
      for (const [id] of behaviour.claims) if (!behaviour.loads.some((load) => load.id === id)) behaviour.claims.delete(id);
    }
  }
  const hand = handReach(town);
  for (const p of town.folk) {
    if (p === odin || distance(p.position, odin.position) > hand) continue;
    if (p.activity === Activity.FetchingMaterials && p.giver === odin.id) {
      town.fetchConstructionMaterials(p);
      continue;
    }
    if (!gives(town, p)) continue;
    const put = intoPool(town, p.carriedProduct, p.carrying);
    if (put <= 0) continue;
    p.carrying -= put;
    p.transfer = { taking: false, at: town.time, toward: { ...odin.position } };
    notePoolMove(town, 'into', p.carriedProduct, p.position, put);
    // It came to give its one: from where it is it goes back to work.
    if (!p.ordered && (p.activity === Activity.Moving || p.activity === Activity.Hauling)) {
      p.path = [];
      p.activity = Activity.Idle;
      p.until = town.time;
    }
  }
}
/** Sends a tree child with its one toward Odin, into whose reach it walks. False when there is no way. */
export function walkToOdin(town: Town, p: Person): boolean {
  const odin = odinAtHand(town);
  if (!odin) return false;
  const to = town.grid.nearestWalkable(odin.position);
  if (town.grid.clear(p.position, to, Infinity, true)) p.path = [{ ...to }];
  else if (!town.walkTo(p, to)) return false;
  p.activity = Activity.Hauling;
  p.target = -1;
  p.until = town.time;
  return true;
}
