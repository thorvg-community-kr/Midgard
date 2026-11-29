// Odin's pouch is the seat's stores. The user, 2026-11-29: "Make Odin and the seat simply the same ... Odin's pouch =
// all the seat's resources, connected, a magical setting." Whatever Odin gets (his own felling and mining, loads drawn
// in from the ground, the one a tree child gives him) goes straight into the stores, and what he spends comes straight
// out of them; he carries nothing of his own. Tree children take their one to the nearer of Odin and a store, and a
// builder fetches from the nearer of the two. The engine moves every piece at once and deterministically;
// `behaviour.poolMoves` only tells the picture what flew where. Nothing here is saved.
import { Product, productKeys, storedResourceKeys } from './building-catalog';
import { drawFromPack } from './carried-resources';
import { resourceAmount, resourceBundle } from './construction-materials';
import { itemSpec } from './equipment';
import { distance, type Point } from './geometry';
import { layLoad } from './ground-loads';
import { odinOf } from './odin-identity';
import { perkCount } from './odin-perks';
import { Activity, type Person } from './person';
import { isTreeBorn } from './sprout-rules';
import type { Town } from './town';
import type { TownState } from './town-state';

export const drawRules = {
  /**
   * Tiles from Odin within which loads fly into the pool, a tree child's one is given to him and a builder receives
   * from him. Three keeps it well inside the band's ground (nine) and its leash (six and a half at the least).
   */
  reach: 3,
  /** Tiles each "Odin's pull" (`odin:pull` in `odin-perks.ts`) adds, and how often it can be chosen: six at most. */
  step: 1,
  picks: 3,
  /** Seconds a move is remembered for the picture. */
  shown: 2,
};
/** How far round him Odin draws in resources now. */
export const drawReach = (town: TownState): number =>
  drawRules.reach + drawRules.step * Math.min(drawRules.picks, perkCount(town, 'odin:pull'));
/** The settlement whose stores are the pool: the first seat's, or the provisions before there is one. */
export const poolVillage = (town: Town): number => town.camp()?.id ?? -1;
/** How much of a product the pool holds: the stores the dock and the inventory show. */
export const poolAmount = (town: Town, product: Product): number => resourceAmount(town.stock(poolVillage(town)), product);
/** Room in the pool for a product: the stores' own limits, none for what they do not limit. */
export function poolRoom(town: Town, product: Product): number {
  const key = productKeys[product];
  if (!key) return 0;
  if (!(storedResourceKeys as readonly string[]).includes(key)) return Infinity;
  const village = poolVillage(town);
  return Math.max(0, resourceAmount(town.capacity(village), product) - resourceAmount(town.stock(village), product));
}
/**
 * Puts up to `count` of a product into the pool, within the stores' limits; returns how many went in. It comes in
 * through Odin, not at the seat: no gain rises over the seat's roof for it (the count rises over him instead).
 */
export function intoPool(town: Town, product: Product, count: number): number {
  const put = Math.max(0, Math.min(count, poolRoom(town, product)));
  // No change of the map: the walk grid is not asked to look again for a delivery.
  if (put > 0) town.reserves(poolVillage(town)).add(resourceBundle(product, put));
  return put;
}
/** Takes up to `count` of a product out of the pool; returns how many came. */
export function fromPool(town: Town, product: Product, count: number): number {
  const stock = town.reserves(poolVillage(town)),
    taken = Math.max(0, Math.min(count, resourceAmount(stock, product)));
  if (taken > 0) stock.subtract(resourceBundle(product, taken));
  return taken;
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
  return Math.max(0, distance(p.position, odin.position) - drawReach(town)) < distance(p.position, door);
}
/** Odin's hands into the pool, or what does not fit on the ground at his feet: he never walks to the stores. */
export function stowOdin(town: Town, odin: Person): void {
  if (odin.carrying <= 0) return;
  const rest = odin.carrying - intoPool(town, odin.carriedProduct, odin.carrying);
  if (rest > 0) layLoad(town, odin.position, odin.carriedProduct, rest);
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
    const put = Math.min(stack.quantity, poolRoom(town, item.product));
    if (put > 0) intoPool(town, item.product, drawFromPack(odin, item.product, put));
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
  for (const p of town.folk) {
    if (p === odin || distance(p.position, odin.position) > reach) continue;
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
