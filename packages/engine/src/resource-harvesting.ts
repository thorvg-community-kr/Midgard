import { approachBasalt, roadWorkSpot } from './person-navigation';
import { digsRoads } from './equipment';
import type { Road } from './road-network';
import { TownState } from './town-state';
import { Building } from './town-models';
import { Person, Activity } from './person';
import { Resources, Product, Structure, isSeat, isMarket, structureSpec } from './building-catalog';
import { Point, point, add, distance, normalized, rotated, scale, segmentDistance, sub } from './geometry';
import { f32 as f } from './numeric';
import { treePosition } from './world-map';
import * as mining from './mining';
import { canHarvest, harvestProduct, minedProduct, supplies } from './harvest-material';
import { inArea } from './realm-layout';
import { acceptsCargo, processingRecipe } from './town-production';
import { packFull, stowCargo } from './carried-resources';
import { odinNearer, poolRoom, walkToOdin } from './odin-pouch';
import type { Town } from './town';
import { itemSpec } from './equipment';
import { isTreeBorn } from './sprout-rules';
import { isFighterType } from './unit-types';
import { raidedAt } from './settlement-defence';
import { odinOf } from './odin-identity';
import { resourceAmount } from './construction-materials';
export interface HarvestTown extends TownState {
  settlementAt(p: Point): number;
  settlementOf(b: Building | Person): number;
  stock(id?: number): Resources;
  capacity(id?: number): Resources;
  walkTo(p: Person, at: Point): boolean;
  arrive(p: Person): void;
  cargoStorage(at: Point, kind?: Product, avoid?: (depot: Building) => boolean): Building | null;
  storageFoundation(p: Person): boolean;
  harvest(p: Person, cell: number, kind: Product, from?: Point): boolean;
  startHarvest(p: Person, around: Point, reach: number, kind?: Product): boolean;
  constructionRoad(id: number): number;
}
export function cargoStorage(this: HarvestTown, from: Point, kind = Product.None, avoid?: (depot: Building) => boolean): Building | null {
  const village = this.settlementAt(from),
    stock = this.stock(village),
    room = this.capacity(village);
  if (kind !== Product.None && resourceAmount(stock, kind) >= resourceAmount(room, kind)) return null;
  const depots = this.placed.filter(
    (b) =>
      b.built() &&
      this.settlementOf(b) === village &&
      (isSeat(b.kind) || b.kind === Structure.Storehouse || isMarket(b.kind) || acceptsCargo(b.kind, kind)),
  );
  depots.sort((a, b) => distance(from, a.door()) - distance(from, b.door()));
  for (const depot of depots)
    if (!avoid?.(depot) && (distance(from, depot.door()) < f(0.05) || this.grid.reaches(from, depot.door()))) return depot;
  return null;
}
/** Cargo stays with its carrier unless the settlement lives off it: food feeds
 * everyone from the pantry, and a workshop can only process what is in store. */
export function keepCargo(this: HarvestTown, p: Person): boolean {
  if (p.carrying <= 0 || p.carriedProduct === Product.Food) return false;
  const job = this.building(p.job);
  if (job && processingRecipe(job.kind)?.input === p.carriedProduct) return false;
  return stowCargo(p);
}
/** What a carrier takes to the stores: its hands, else the first resource of its pack (an older save's tree child). */
function cargoProduct(p: Person): Product {
  if (p.carrying > 0) return p.carriedProduct;
  for (const stack of p.inventory) {
    const item = stack && itemSpec(stack.item);
    if (item?.category === 'resource') return item.product;
  }
  return p.carriedProduct;
}
/**
 * Where a carrier puts its load in: a place of its own along the front of the store, so that carriers of one coming
 * and going do not all stand on the door's one point. The same place every trip, so its way there is walked again.
 */
function depotSpot(town: HarvestTown, depot: Building, p: Person): Point {
  const door = depot.door(),
    across = ((p.id * 7) % 5) - 2,
    spot = add(door, rotated(point(across * 0.3, (p.id % 2) * 0.12), depot.angle));
  return !across || depot.footprint().contains(spot, f(0.1)) || !town.grid.walkable(spot) || !town.grid.clear(door, spot, Infinity, true)
    ? door
    : spot;
}
/**
 * Takes the carrier's load to be put in: a tree child to the nearer of Odin and the nearest store that takes it (the
 * user: "if the seat is nearer than Odin, they carry the resource to the seat; if Odin is nearer, they put it into
 * Odin"), anyone else to the store.
 */
export function haulCargo(this: HarvestTown, p: Person): boolean {
  const product = cargoProduct(p),
    town = this as unknown as Town,
    // A worker does not walk its load into raiders (the user: "There are still cases where the units idle; they
    // stop."): while a store has raiders at it, it brings its one to Odin if he stands clear of them, else to a store
    // with none, else it keeps it until a delivery is safe.
    wary = isTreeBorn(p) && !isFighterType(p),
    raided = (depot: Building) => wary && raidedAt(town, depot.door()),
    near = this.cargoStorage(p.position, product),
    depot = near && raided(near) ? this.cargoStorage(p.position, product, raided) : near,
    odin = odinOf(town),
    odinClear = !wary || !odin || !raidedAt(town, odin.position);
  if (isTreeBorn(p) && p.carrying > 0 && poolRoom(town, product) > 0 && odinClear &&
      (odinNearer(town, p, depot?.door() ?? null) || (!!near && depot !== near)))
    return walkToOdin(town, p);
  if (!depot || !this.walkTo(p, depotSpot(this, depot, p))) return false;
  p.activity = Activity.Hauling;
  p.target = depot.id;
  p.until = this.time;
  if (!p.moving()) this.arrive(p);
  return true;
}
export function startFelling(this: HarvestTown, p: Person, around: Point, reach: number): boolean {
  return this.startHarvest(p, around, reach, Product.Wood);
}
export function startMining(this: HarvestTown, p: Person, around: Point, reach: number): boolean {
  return this.startHarvest(p, around, reach, Product.Stone);
}
/** Fells the next tree of a tile; with `from`, standing on that side of it. */
export function fellTree(this: HarvestTown, p: Person, cell: number, from?: Point): boolean {
  return this.harvest(p, cell, Product.Wood, from);
}
/** True when a source of `kind` is in sight within `reach`; `untaken` leaves out a tree or rock that someone is working. */
export function resourceNearby(this: HarvestTown, around: Point, reach: number, kind: Product, untaken = false): boolean {
  const taken = untaken
    ? new Set(this.folk.filter((p) => p.activity === Activity.Felling || p.activity === Activity.Mining).map((p) => p.tree))
    : null;
  for (
    let y = Math.max(0, Math.trunc(f(around.y - reach)));
    y <= Math.min(this.world.height() - 1, Math.trunc(f(around.y + reach)));
    ++y
  )
    for (
      let x = Math.max(0, Math.trunc(f(around.x - reach)));
      x <= Math.min(this.world.width() - 1, Math.trunc(f(around.x + reach)));
      ++x
    ) {
      if (!supplies(this.world, x, y, kind) || taken?.has(y * this.world.width() + x)) continue;
      const foot =
        minedProduct(kind)
          ? mining.position(x, y)
          : treePosition(this.world, x, y, this.world.at(x, y).trees - 1);
      if (distance(around, foot) <= reach && this.world.revealed(foot)) return true;
    }
  return false;
}
export function startHarvest(
  this: HarvestTown,
  p: Person,
  around: Point,
  reach: number,
  kind = Product.None,
): boolean {
  // A tree child with its one is full: it takes it home before it gathers more.
  if (p.carrying || !canHarvest(p, kind) || (isTreeBorn(p) && packFull(p))) return false;
  const products = kind === Product.None ? [Product.Wood, Product.Stone] : [kind];
  const candidates: { gap: number; cell: number; product: Product }[] = [],
    x0 = Math.max(0, Math.floor(f(around.x - reach))),
    x1 = Math.min(this.world.width() - 1, Math.ceil(f(around.x + reach))),
    y0 = Math.max(0, Math.floor(f(around.y - reach))),
    y1 = Math.min(this.world.height() - 1, Math.ceil(f(around.y + reach))),
    village = this.settlementAt(around),
    room = this.capacity(village),
    treasury = this.stock(village);
  // Idle hands gather for the buildings that use the bones. A direct mining order works from the first day.
  if (kind === Product.None && this.placed.some(b => (b.kind === Structure.Weaponsmith || b.kind === Structure.Shrine) &&
      b.built() && b.faction === p.faction && this.settlementOf(b) === village)) products.push(Product.Bones);
  for (let y = y0; y <= y1; ++y)
    for (let x = x0; x <= x1; ++x) {
      const cell = y * this.world.width() + x;
      for (const product of products) {
        const stone = minedProduct(product),
          construction = p.task === Activity.Building || p.task === Activity.Roadwork;
        if (
          village >= 0 &&
          !construction &&
          resourceAmount(room, product) - resourceAmount(treasury, product) < 3
        )
          continue;
        if (!supplies(this.world, x, y, product)) continue;
        const foot = stone
          ? mining.position(x, y)
          : treePosition(this.world, x, y, this.world.at(x, y).trees - 1);
        if (distance(foot, around) <= reach && this.world.revealed(foot))
          candidates.push({ gap: distance(p.position, foot), cell, product });
      }
    }
  candidates.sort((a, b) => a.gap - b.gap);
  // A worker takes its work away from raiders: a tree or rock with one at it comes after every other (the nearest
  // few are looked at, as the rest are seldom reached).
  if (isTreeBorn(p) && !isFighterType(p) && candidates.length > 1) {
    const raided = new Set<number>(),
      width = this.world.width();
    for (const c of candidates.slice(0, 24))
      if (raidedAt(this, point((c.cell % width) + 0.5, Math.trunc(c.cell / width) + 0.5))) raided.add(c.cell);
    if (raided.size) candidates.sort((a, b) => Number(raided.has(a.cell)) - Number(raided.has(b.cell)) || a.gap - b.gap);
  }
  for (const candidate of candidates) if (this.harvest(p, candidate.cell, candidate.product)) return true;
  return false;
}
export function harvest(this: HarvestTown, p: Person, cell: number, kind: Product, from?: Point): boolean {
  if (cell < 0 || cell >= this.world.width() * this.world.height()) return false;
  const x = cell % this.world.width(),
    y = Math.trunc(cell / this.world.width()),
    village = this.settlementAt(point(x + 0.5, y + 0.5)),
    treasury = this.stock(village),
    stone = minedProduct(kind),
    foundation = !stone && this.storageFoundation(p),
    construction = p.task === Activity.Building || p.task === Activity.Roadwork,
    clearing = !stone && construction,
    product = clearing ? Product.Wood : harvestProduct(this.world, x, y, stone),
    stockpile =
      foundation &&
      (!p.carrying || p.carriedProduct === Product.Wood) &&
      (!this.cargoStorage(p.position) || treasury.wood >= this.capacity(village).wood),
    room = this.capacity(village),
    full = !inArea(this.realmArea, point(x, y)) && resourceAmount(treasury, product) >= resourceAmount(room, product);
  const basalt = stone && cell === this.world.basaltCell;
  if (!canHarvest(p, product, basalt)) return false;
  if ((p.carrying && !stockpile) || (isTreeBorn(p) && packFull(p)) || (village >= 0 && !construction && !foundation && !clearing && full))
    return false;
  if (
    (stone ? !mining.deposit(this.world, x, y) : !this.world.at(x, y).trees) ||
    this.folk.some(
      (other) =>
        other.id !== p.id &&
        (other.activity === Activity.Felling || other.activity === Activity.Mining) &&
        other.tree === cell,
    )
  )
    return false;
  const foot = stone ? mining.position(x, y) : treePosition(this.world, x, y, this.world.at(x, y).trees - 1);
  if (!this.world.revealed(foot)) return false;
  if (basalt) {
    if (!approachBasalt(this, p, foot)) return false;
  } else {
    // A tree of a road's way is felled from the front's side, so that whoever fells it has no way back to walk.
    const side = from && distance(from, foot) > f(0.3) ? scale(normalized(sub(from, foot)), 0.26) : point(-0.18, 0.18),
      approach = this.grid.nearestWalkable(add(foot, side));
    if (distance(approach, foot) > f(0.8) || !this.walkTo(p, approach)) return false;
  }
  p.activity = stone ? Activity.Mining : Activity.Felling;
  p.tree = cell;
  const job = this.building(p.job);
  p.target =
    job &&
    (p.task === Activity.Working || !p.ordered) &&
    job.kind === (stone ? Structure.Quarry : Structure.Lumberyard)
      ? p.job
      : -1;
  p.until = this.time + 1e9;
  if (!p.moving()) this.arrive(p);
  return true;
}
export function storageFoundation(this: HarvestTown, p: Person): boolean {
  const place = p.task === Activity.Building ? this.building(p.taskSite) : null;
  return (
    !!place &&
    !place.built() &&
    (isSeat(place.kind) || place.kind === Structure.Storehouse || isMarket(place.kind))
  );
}
export function layRoadFirst(this: HarvestTown, p: Person, site: number): boolean {
  const road = this.network.road(this.constructionRoad(site));
  if (!road || !digsRoads(p) || !this.walkTo(p, roadWorkSpot(this,p,road))) return false;
  if (p.task === Activity.Idle) {
    p.task = Activity.Building;
    p.taskSite = site;
  }
  p.activity = Activity.Roadwork;
  p.target = road.id;
  return true;
}
/** Trees standing on what is left of a road, nearest the work front first. Each
 * entry is a tile and how far along the unbuilt line (in tiles) it stands: where the line passes it closest. */
function roadTrees(town: HarvestTown, road: Road): { cell: number; ahead: number }[] {
  const length = Math.max(f(0.1), road.length()),
    step = 0.25,
    band = f(TownState.roadHalfWidth + f(0.3)),
    found = new Map<number, { ahead: number; gap: number }>();
  let before = road.workPoint();
  for (let ahead = step; ; ahead += step) {
    const share = Math.min(1, road.built + ahead / length),
      at = road.constructionPoint(share);
    for (let y = Math.floor(Math.min(before.y, at.y) - 1); y <= Math.floor(Math.max(before.y, at.y) + 1); ++y)
      for (let x = Math.floor(Math.min(before.x, at.x) - 1); x <= Math.floor(Math.max(before.x, at.x) + 1); ++x) {
        if (!town.world.inside(x, y)) continue;
        const cell = y * town.world.width() + x;
        let gap = Infinity;
        for (let index = 0; index < town.world.at(x, y).trees; ++index)
          gap = Math.min(gap, segmentDistance(treePosition(town.world, x, y, index), before, at));
        if (gap > band) continue;
        const known = found.get(cell);
        if (!known || gap < known.gap) found.set(cell, { ahead: ahead - step / 2, gap });
      }
    before = at;
    if (share >= 1) break;
  }
  return [...found].map(([cell, { ahead }]) => ({ cell, ahead })).sort((a, b) => a.ahead - b.ahead || a.cell - b.cell);
}
/** How close ahead of the work front a standing tree stops the laying: the road is laid right up to it. */
const roadTreeStop = 0.55;
/** How far a road worker walks from where they stand to the next tree of the way; a farther one waits for the front. */
const roadTreeReach = 4;
/** The tree a builder fells next for a site or a road, or -1. `laying` is a road worker at the front with the way
 * ahead clear enough to lay: only a tree that stops the front takes them off it. */
export function constructionTree(this: HarvestTown, p: Person, activity: Activity, target: number, laying = false): number {
  const place = activity === Activity.Building ? this.building(target) : null,
    road = activity === Activity.Roadwork ? this.network.road(target) : null;
  if (!place && (!road || road.built >= 1)) return -1;
  if (road) {
    // The front is laid up to a tree and the tree felled there; whoever is out felling goes on with the
    // trees near them, nearest the front first, instead of a trip ahead and back for every tree.
    const felling = (cell: number): boolean =>
      this.folk.some((other) => other.id !== p.id && other.activity === Activity.Felling && other.tree === cell);
    // Whoever has just felled beside a tree goes on with that stand; a crew mate
    // farther off does not walk over to take it from under them.
    const nearerHand = (cell: number): boolean => {
      const x = cell % this.world.width(),
        y = Math.trunc(cell / this.world.width()),
        foot = treePosition(this.world, x, y, this.world.at(x, y).trees - 1),
        gap = distance(p.position, foot);
      return this.folk.some(
        (other) =>
          other.id !== p.id &&
          other.health > 0 &&
          other.activity === Activity.Collecting &&
          other.task === Activity.Roadwork &&
          other.faction === p.faction &&
          distance(other.position, foot) < Math.min(gap, 2.5),
      );
    };
    const trees = roadTrees(this, road),
      stopping = trees.find((tree) => tree.ahead <= roadTreeStop)?.cell ?? -1;
    // Whoever lays stays with the front. A tree far ahead that a crew mate lets go for a moment must not send them
    // up the road and back again.
    if (laying) return stopping;
    const near = trees.filter((tree) => {
        const x = tree.cell % this.world.width(),
          y = Math.trunc(tree.cell / this.world.width());
        return distance(p.position, treePosition(this.world, x, y, this.world.at(x, y).trees - 1)) <= roadTreeReach;
      }),
      // A stand is in a mate's hand only while they pick up what fell: its next tree is still better than the
      // walk back to the front.
      free = near.find((tree) => !felling(tree.cell) && !nearerHand(tree.cell)) ?? near.find((tree) => !felling(tree.cell));
    if (free) return free.cell;
    // Someone else has every tree near in hand: wait only for one that stops the front itself.
    return stopping;
  }
  const from = place!.center,
    reach = structureSpec(place!.kind).size;
  let found = -1,
    claimed = -1,
    best = Infinity;
  for (
    let y = Math.max(0, Math.trunc(f(from.y - reach)));
    y <= Math.min(this.world.height() - 1, Math.trunc(f(from.y + reach)));
    ++y
  )
    for (
      let x = Math.max(0, Math.trunc(f(from.x - reach)));
      x <= Math.min(this.world.width() - 1, Math.trunc(f(from.x + reach)));
      ++x
    ) {
      let blocking = false;
      for (let index = 0; index < this.world.at(x, y).trees; ++index) {
        const foot = treePosition(this.world, x, y, index);
        blocking ||= place!.footprint().contains(foot, f(0.15));
      }
      if (!blocking) continue;
      const cell = y * this.world.width() + x;
      if (
        this.folk.some(
          (other) => other.id !== p.id && other.activity === Activity.Felling && other.tree === cell,
        )
      ) {
        claimed = cell;
        continue;
      }
      const gap = distance(p.position, treePosition(this.world, x, y, this.world.at(x, y).trees - 1));
      if (gap < best) {
        best = gap;
        found = cell;
      }
    }
  return found >= 0 ? found : claimed;
}
