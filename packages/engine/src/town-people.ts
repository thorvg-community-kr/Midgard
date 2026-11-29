import { itemSpec } from './equipment';
// Arrivals and idle thought; the settlement's work is chosen in unit-scheduler.
import { isOdin } from './odin-identity';
import { ownStand } from './odin-on-his-own';
import { gapTo } from './odin-act';
import { TownState } from './town-state';
import { Person, Activity, Role } from './person';
import { Building } from './town-models';
import { Product, Resources } from './building-catalog';
import { Point, point, add, distance } from './geometry';
import { f32 as f } from './numeric';
import { CampEconomy } from './camp-economy';
import { harvestDuration, minedSeconds } from './work-timing';
import { buildingWorkSpot } from './person-navigation';
import { finishMove } from './unit-orders';
import { resourceAmount, resourceBundle } from './construction-materials';
import { takenFrom } from './harvest-trips';
import { notePoolMove } from './odin-pouch';
import { isTreeBorn } from './sprout-rules';
import { harvestAmount, harvestProduct } from './harvest-material';
export interface PeopleTown extends TownState {
  fetchConstructionMaterials(p: Person): void;
  deliverConstructionMaterials(p: Person): void;
  resumeOrder(p: Person): boolean;
  walkTo(p: Person, at: Point): boolean;
  settlementOf(p: Person | Building): number;
  scheduleAutomatic(p: Person): boolean;
  haulCargo(p: Person): boolean;
  keepCargo(p: Person): boolean;
  nearest(at: Point, match: (b: Building) => boolean): Building | null;
  roadReady(id: number): boolean;
  startHarvest(p: Person, around: Point, reach: number, kind?: Product): boolean;
  camp(id?: number): Building | null;
  site(id: number): Building | null;
  reserves(village: number): Resources;
  economy(village: number): CampEconomy;
  capacity(village?: number): Resources;
  store(gain: Resources, village: number): void;
}
export function think(this: PeopleTown, p: Person): void {
  if (p.role === Role.Resident && !p.autoMode && p.task === Activity.Idle && !p.ordered) {
    p.activity = Activity.Holding;
    p.path = [];
    p.until = Infinity;
    return;
  }
  if (p.role === Role.Resident) {
    if (p.ordered && p.task === Activity.Idle) { p.ordered = false; p.autoMode = true; }
    if (p.ordered && this.resumeOrder(p)) return;
    this.scheduleAutomatic(p);
    return;
  }
  p.target = -1;
  p.tree = -1;
  if (p.ordered && this.resumeOrder(p)) return;
  if (this.resumeOrder(p)) return;
  const anchor = this.camp(this.settlementOf(p)),
    around = anchor ? anchor.door() : p.position;
  p.activity = Activity.Idle;
  this.walkTo(
    p,
    this.grid.nearestWalkable(
      add(around, point(f(f(this.roll() * 3) - f(1.5)), f(f(this.roll() * 3) - f(1.5)))),
    ),
  );
  p.until = this.time + 3 + f(this.roll() * 5);
}
export function arrive(this: PeopleTown, p: Person): void {
  if (p.approachingOrder) {
    p.approachingOrder = false;
    this.resumeOrder(p);
    return;
  }
  const place = this.site(p.target),
    village = this.settlementOf(place ?? p),
    treasury = this.reserves(village),
    atBuilding =
      [Activity.Hauling, Activity.Building, Activity.Working].includes(p.activity) ||
      (p.activity === Activity.FetchingMaterials && p.target >= 0) ||
      (p.activity === Activity.DeliveringMaterials && !p.supplyRoad);
  // Odin on his own hands it in from where he stands while the site is within his reach.
  const stand = place && isOdin(p) && p.activity === Activity.DeliveringMaterials ? ownStand(this, p, 'build', gapTo(place, p.position)) : null;
  const arrival = stand ?? (place && (p.activity === Activity.Building || p.activity === Activity.Working)
    ? buildingWorkSpot(this,p,place) : place?.door());
  // Affiliation may change while walking or after loading an interrupted visit.
  if (atBuilding && place && place.faction !== p.faction) {
    p.path = []; p.activity = Activity.Idle; p.inside = false; p.target = -1;
    p.ordered = p.approachingOrder = false; p.until = this.time;
    if (p.taskSite === place.id) { p.task = Activity.Idle; p.taskSite = -1; p.autoMode = true; }
    if (p.job === place.id && place.faction !== p.faction) p.job = -1;
    return;
  }
  if (atBuilding && place && arrival && distance(p.position, arrival) > f(0.02)) {
    if (!this.walkTo(p, arrival)) {
      p.activity = Activity.Idle;
      p.until = this.time + 3;
    }
    return;
  }
  switch (p.activity) {
    case Activity.FetchingMaterials:
      this.fetchConstructionMaterials(p);
      break;
    case Activity.DeliveringMaterials:
      this.deliverConstructionMaterials(p);
      break;
    case Activity.Idle:
      if (p.role === Role.Resident && p.autoMode && p.job < 0) p.until = this.time + 1 + f(this.roll() * 2);
      break;
    case Activity.Moving:
      // A walker who settled around an occupied point has finished. At the click itself keep the
      // ordinary arrival phase: the settlement planner can claim its founder before idle work resumes.
      if (p.ordered && p.task === Activity.Moving && distance(p.position, p.goal) > f(0.2)) {
        finishMove(p, this.time);
        break;
      }
      p.activity = Activity.Holding;
      p.until = p.task !== Activity.Idle ? this.time : this.time + 10;
      break;
    case Activity.Hauling: {
      if (p.carrying > 0 && (!place || !place.built())) {
        p.activity = Activity.Idle;
        p.until = this.time;
        break;
      }
      p.load = 0;
      const limit = this.capacity(village),
        room = resourceAmount(limit, p.carriedProduct) - resourceAmount(treasury, p.carriedProduct),
        delivered = Math.min(p.carrying, Math.max(0, room));
      this.store(resourceBundle(p.carriedProduct, delivered), village);
      // A tree child's one put in at the store: a small pop there (`odin-pouch.ts`).
      if (delivered > 0 && place && isTreeBorn(p)) notePoolMove(this, 'store', p.carriedProduct, place.door(), delivered);
      p.carrying -= delivered;
      let unloadedAny = delivered > 0;
      // A trip to storage empties the whole pack, not just the hands.
      for (let slot = 0; slot < p.inventory.length; ++slot) {
        const stack = p.inventory[slot],
          item = stack && itemSpec(stack.item);
        if (!stack || !item || item.category !== 'resource') continue;
        const space = resourceAmount(limit, item.product) - resourceAmount(treasury, item.product),
          unloaded = Math.min(stack.quantity, Math.max(0, space));
        this.store(resourceBundle(item.product, unloaded), village);
        stack.quantity -= unloaded;
        if (unloaded > 0) unloadedAny = true;
        if (!stack.quantity) p.inventory[slot] = null;
      }
      if (unloadedAny) p.transfer = { taking: false, at: this.time, toward: place?.center };
      p.activity = Activity.Idle;
      p.until = this.time + (p.carrying ? 2 : 0);
      break;
    }
    case Activity.Felling:
    case Activity.Mining: {
      // A source a tree child has carried some of goes on from where it was left (`harvest-trips.ts`); a rock of
      // stone from its last fracture.
      const stone = p.activity === Activity.Mining,
        duration = harvestDuration(p, stone),
        tile = this.world.tiles[p.tree],
        product = tile ? harvestProduct(this.world, p.tree % this.world.width(), Math.trunc(p.tree / this.world.width()), stone) : Product.Wood,
        done = !tile ? 0 : stone && product === Product.Stone
          ? minedSeconds(tile.miningStage ?? 0, duration)
          : (duration * takenFrom(this, p.tree, product)) / harvestAmount(product);
      p.until = this.time + duration - done;
      break;
    }
    case Activity.Leaving:
      p.health = -1;
      break;
    case Activity.Arriving:
      p.activity = Activity.Idle;
      break;
    case Activity.Working:
      // Arrival starts the requested work; it does not complete the player's
      // order. The scheduler preserves it through work, supplies and recovery.
      if (!place) p.activity = Activity.Idle;
      break;
    case Activity.Building:
      if (!place) p.activity = Activity.Idle;
      break;
    case Activity.Roadwork:
      if (!this.network.road(p.target)) p.activity = Activity.Idle;
      break;
    default:
      break;
  }
}
