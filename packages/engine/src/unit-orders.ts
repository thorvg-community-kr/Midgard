import { dungeonAttackProblem, targetedDungeon } from './dungeon-siege';
import { ownStand } from './odin-on-his-own';
import { gapTo } from './odin-act';
import { isOdin } from './odin-identity';
// Explicit resident commands. Absolute order timers remain double precision.
import { TownState } from './town-state';
import { Building } from './town-models';
import { Activity, Person, Role, Monster } from './person';
import { Product, Resources, structureSpec } from './building-catalog';
import { Point, point, add, distance } from './geometry';
import { f32 as f } from './numeric';
import { treePosition } from './world-map';
import * as mining from './mining';
import { canHarvest, harvestProduct, minedProduct } from './harvest-material';
import { resourceAmount } from './construction-materials';
import { digsRoads } from './equipment';
import { inArea } from './realm-layout';
import { approachBasalt, roadLayReach, roadWorkSpot, buildingWorkSpot, waitsForFront } from './person-navigation';
import type { Town } from './town';
import { canControl, sameFaction } from './faction';
import { clearAutomaticConstruction } from './automatic-work';
import { emptyHanded } from './construction-work';
import { isTreeBorn } from './sprout-rules';
import { siteRingSpot } from './site-ring';
/** Seconds a tree child that has finished a move waits before its automatic work takes it again (the user: 0.1 s). */
export const autoResume = 0.1;
/** Seconds a resident waits at the clicked ground before automatic work takes it again. */
const residentWait = 1.5;
export interface OrderTown extends TownState {
  recount(): void;
  staff(): void;
  walkTo(p: Person, to: Point): boolean;
  setOrder(p: Person, task: Activity, site?: number): void;
  arrive(p: Person): void;
  creature(id: number): Monster | null;
  orderHarvest(ids: number[], cell: number, kind: Product): boolean;
  settlementAt(p: Point): number;
  capacity(id?: number): Resources;
  stock(id?: number): Resources;
  resumeOrder(p: Person): boolean;
  site(id: number): Building | null;
  roadWorkTarget(id: number): number;
  roadWorkTargetFor(p: Person): number;
  moveOrder(ids: number[], to: Point, attack: boolean): boolean;
  orderStop(ids: number[]): void;
  prepareConstruction(p: Person, work: Activity, id: number): boolean;
  collectConstructionSurplus(p: Person, work: Activity, id: number): boolean;
  haulCargo(p: Person): boolean;
  keepCargo(p: Person): boolean;
  harvest(p: Person, cell: number, kind: Product): boolean;
  startHarvest(p: Person, around: Point, reach: number, kind?: Product): boolean;
  resourceNearby(around: Point, reach: number, kind: Product, untaken?: boolean): boolean;
  constructionTree(p: Person, activity: Activity, target: number, laying?: boolean): number;
  fellTree(p: Person, cell: number, from?: Point): boolean;
}
export function setOrder(this: OrderTown, p: Person, task: Activity, site = -1): void {
  if (isOdin(p)) this.odinDirection = undefined;
  // An order that takes a resident out of bed keeps them up; an order to bed ends it.
  clearAutomaticConstruction(p);
  p.transfer = null;
  p.herdAnimal = -1;
  p.clearing = -1;
  if (task !== Activity.Crafting) { p.craftItem = null; p.craftWorkshop = -1; p.craftProgress = 0; p.refining = Product.None; p.refineProgress = 0; }
  p.approachingOrder = false;
  p.hunting = false; p.attackPerson = p.workField = -1;
  p.recoveringRest = p.recoveringHealth = false;
  p.supplyTarget = -1;
  p.supplyRoad = false;
  p.task = task;
  p.taskSite = site;
  p.ordered = true;
  p.until = 0;
  p.foe = -1;
  p.tree = -1;
  p.aggressive = true;
  p.target = site;
  p.holding = false;
}
export function orderStop(this: OrderTown, ids: number[]): void {
  for (const p of this.folk) {
    if (!canControl(p, this.controlFaction) || !ids.includes(p.id)) continue;
    p.approachingOrder = false;
    p.transfer = null;
    p.clearing = -1;
    p.hunting = false; p.attackPerson = p.workField = -1;
    p.recoveringRest = p.recoveringHealth = false;
    p.autoMode = false;
    p.ordered = false;
    p.herdAnimal = -1;
    p.trainingCalling = -1;
    p.craftItem = null; p.craftWorkshop = -1; p.craftProgress = 0; p.refining = Product.None; p.refineProgress = 0;
    p.task = Activity.Idle;
    p.taskSite = -1;
    p.supplyTarget = -1;
    p.supplyRoad = false;
    p.job = -1;
    p.path = [];
    p.tree = p.foe = p.target = -1;
    p.aggressive = false;
    p.holding = false;
    p.activity = Activity.Holding;
    p.until = Infinity;
  }
  this.recount();
  ++this.changes;
}
/** The chosen residents hold their ground: they stand, strike whatever comes into reach and never chase;
 * skills left on auto still fire. Any other order ends it. Returns how many hold. */
export function orderHold(this: OrderTown, ids: number[]): number {
  const chosen = this.folk.filter((p) => canControl(p, this.controlFaction) && ids.includes(p.id));
  this.orderStop(chosen.map((p) => p.id));
  for (const p of chosen) {
    p.holding = true;
    if (isOdin(p)) this.odinDirection = undefined;
  }
  return chosen.length;
}
export function setAuto(this: OrderTown, id: number, enabled: boolean): void {
  for (const p of this.folk) {
    if (p.id !== id || !canControl(p, this.controlFaction)) continue;
    p.autoMode = enabled;
    p.holding = false;
    p.recoveringRest = p.recoveringHealth = false;
    if (enabled || !p.ordered) {
      if (!enabled) p.job = -1;
      p.path = [];
      p.tree = p.foe = p.target = -1;
      p.aggressive = false;
      p.approachingOrder = false;
      p.ordered = false;
      p.trainingCalling = -1;
      p.craftItem = null; p.craftWorkshop = -1; p.craftProgress = 0; p.refining = Product.None; p.refineProgress = 0;
    p.task = Activity.Idle;
      p.taskSite = -1;
      p.supplyTarget = -1;
      p.supplyRoad = false;
      p.activity = enabled ? Activity.Idle : Activity.Holding;
      p.until = enabled ? this.time : Infinity;
    }
  }
  this.recount();
  this.staff();
  ++this.changes;
}
export function moveOrder(this: OrderTown, ids: number[], to: Point, attack: boolean): boolean {
  const destination = this.grid.nearestWalkable(to);
  let accepted = false;
  for (const p of this.folk) {
    if (!ids.includes(p.id) || !canControl(p, this.controlFaction) || !this.walkTo(p, destination)) continue;
    const disengaging = !attack && (p.activity === Activity.Fighting ||
      (p.ordered && p.task === Activity.Moving && !p.aggressive)) ? p.foe : -1;
    this.setOrder(p, Activity.Moving);
    p.foe = disengaging;
    p.aggressive = attack;
    p.goal = { ...destination };
    p.activity = Activity.Moving;
    if (!p.moving()) this.arrive(p);
    accepted = true;
  }
  return accepted;
}
export function approachOrder(this: OrderTown, ids: number[], to: Point): void {
  for (const p of this.folk) {
    if (!p.ordered || p.task === Activity.Idle || p.task === Activity.Moving || !ids.includes(p.id)) continue;
    if (!this.walkTo(p, this.grid.nearestWalkable(to))) continue;
    p.approachingOrder = true;
    p.goal = { ...this.grid.nearestWalkable(to) };
    p.activity = Activity.Moving;
    p.foe = -1;
    if (!p.moving()) this.arrive(p);
  }
}
export function orderMove(this: OrderTown, ids: number[], to: Point): void {
  this.moveOrder(ids, to, false);
}
export function orderAttackMove(this: OrderTown, ids: number[], to: Point): void {
  this.moveOrder(ids, to, true);
}
export function orderAttackPerson(this: OrderTown, ids: number[], target: number): boolean {
  const other = this.person(target);
  if (!other || other.health <= 0 || other.activity === Activity.Leaving) return false;
  let accepted = false;
  for (const p of this.folk) {
    if (!canControl(p, this.controlFaction) || !ids.includes(p.id) || p.id === target) continue;
    // Companions are never attacked, not even on an explicit order.
    if ((other.role === Role.Resident || isOdin(other)) && sameFaction(other, p)) continue;
    if (!this.walkTo(p, other.inside ? other.entrance : other.position)) continue;
    this.setOrder(p, Activity.Fighting, target);
    p.attackPerson = target; p.activity = Activity.Fighting; accepted = true;
  }
  return accepted;
}
export function orderAttack(this: OrderTown, ids: number[], monster: number): boolean {
  const target = this.creature(monster);
  if (!target || target.health <= 0 || target.insideLair) return false;
  if (target.pen >= 0) return false;
  const group = this.folk.filter(p => canControl(p, this.controlFaction) && ids.includes(p.id));
  let any = false;
  for (const p of group) {
    this.setOrder(p, Activity.Fighting, monster);
    p.foe = monster;
    p.activity = Activity.Fighting;
    p.path = [];
    any = true;
  }
  return any;
}
export function orderChop(this: OrderTown, ids: number[], cell: number): boolean {
  return this.orderHarvest(ids, cell, Product.Wood);
}
export function orderMine(this: OrderTown, ids: number[], cell: number): boolean {
  return this.orderHarvest(ids, cell, Product.Stone);
}
export function orderHarvest(this: OrderTown, ids: number[], cell: number, kind: Product): boolean {
  if (cell < 0 || cell >= this.world.width() * this.world.height()) return false;
  const x = cell % this.world.width(),
    y = Math.trunc(cell / this.world.width()),
    stone = minedProduct(kind);
  if (stone ? !mining.deposit(this.world, x, y) : !this.world.at(x, y).trees) return false;
  const village = this.settlementAt(point(f(x + f(0.5)), f(y + f(0.5)))),
    room = this.capacity(village),
    treasury = this.stock(village),
    product = harvestProduct(this.world, x, y, stone),
    basalt = stone && cell === this.world.basaltCell;
  if (village >= 0 && !inArea(this.realmArea, point(x, y)) && resourceAmount(treasury, product) >= resourceAmount(room, product)) return false;
  const foot = stone ? mining.position(x, y) : treePosition(this.world, x, y, this.world.at(x, y).trees - 1);
  if (!this.world.revealed(foot)) return false;
  let any = false;
  for (const p of this.folk) {
    if (!canControl(p, this.controlFaction) || !ids.includes(p.id) || !canHarvest(p, product, basalt)) continue;
    if (
      this.folk.some(
        (other) =>
          other.id !== p.id &&
          other.tree === cell &&
          (other.activity === Activity.Felling || other.activity === Activity.Mining),
      )
    )
      continue;
    const reachable = isOdin(p) && ownStand(this, p, stone ? 'mine' : 'fell', distance(p.position, foot))
      ? true
      : basalt
      ? approachBasalt(this, p, foot)
      : this.walkTo(p, this.grid.nearestWalkable(add(foot, point(-0.18, 0.18))));
    if (!reachable) continue;
    this.setOrder(p, stone ? Activity.Mining : Activity.Felling, cell);
    p.goal = foot;
    p.path = [];
    this.resumeOrder(p);
    any = true;
  }
  return any;
}
export function orderBuild(this: OrderTown, ids: number[], id: number): boolean {
  const place = this.building(id);
  if (!place || place.faction !== this.controlFaction || (place.built() && place.health >= 1)) return false;
  let any = false;
  for (const p of this.folk) {
    if (!canControl(p, this.controlFaction) || !ids.includes(p.id)) continue;
    // Odin on his own builds from where he stands when the site lies within his reach.
    const stand = isOdin(p) ? ownStand(this, p, 'build', gapTo(place, p.position)) : null;
    // A tree child goes straight to its own place round the site, not first to the door the whole crew shares.
    const own = !stand && isTreeBorn(p) && !place.built() ? siteRingSpot(this, p, place) : null,
      to = stand ?? own ?? place.door();
    if (!this.walkTo(p, to)) continue;
    this.setOrder(p, Activity.Building, id);
    any = true;
    // Nobody walks to a site with nothing to build with: they set out for what it lacks from where they stand.
    if (emptyHanded(this as unknown as Town, p, Activity.Building, id)) {
      p.path = [];
      this.resumeOrder(p);
      continue;
    }
    // A click first brings the resident to the site. Supply gathering starts
    // only after arrival; it must not silently redirect the initial command.
    p.goal = to; p.approachingOrder = true; p.activity = Activity.Moving;
    if (!p.moving()) this.arrive(p);
  }
  return any;
}
export function assignJob(this: OrderTown, ids: number[], id: number): boolean {
  const place = this.site(id);
  if (!place || place.faction !== this.controlFaction || !place.built() || structureSpec(place.kind).jobs === 0) return false;
  let any = false;
  for (const p of this.folk) {
    if (
      !canControl(p, this.controlFaction) ||
      p.health <= 0 ||
      !ids.includes(p.id)
    )
      continue;
    this.recount();
    if (p.job !== id && place.workers >= structureSpec(place.kind).jobs) break;
    p.job = id;
    this.setOrder(p, Activity.Working, id);
    // Explicit work also enables the resident's critical-care checks after Stop.
    p.autoMode = true;
    p.path = [];
    p.activity = Activity.Idle;
    p.until = this.time;
    any = true;
  }
  this.recount();
  if (any) ++this.changes;
  return any;
}
export function orderRoadwork(this: OrderTown, ids: number[], id: number): boolean {
  const wanted = this.network.road(id),
    road = this.network.road(this.roadWorkTarget(id));
  if (!wanted || !road || (wanted.built >= 1 && wanted.paving < 0 && wanted.wear <= 0)) return false;
  if (wanted.faction !== this.controlFaction) return false;
  let any = false;
  for (const p of this.folk) {
    if (!canControl(p, this.controlFaction) || !ids.includes(p.id)) continue;
    if (!digsRoads(p)) continue;
    if (!this.walkTo(p, roadWorkSpot(this,p,road))) continue;
    this.setOrder(p, Activity.Roadwork, id);
    any = true;
    p.target = road.id;
    if (emptyHanded(this as unknown as Town, p, Activity.Roadwork, road.id)) {
      p.path = [];
      p.activity = Activity.Idle;
      this.resumeOrder(p);
      continue;
    }
    p.activity = Activity.Roadwork;
  }
  return any;
}
/** Complete the walking order after reaching the click or the free ground beside it. */
export function finishMove(p: Person, now: number): void {
  if (p.task !== Activity.Holding) p.autoMode = !isOdin(p);
  p.trainingCalling = -1;
  p.task = Activity.Idle;
  p.taskSite = -1;
  p.ordered = p.aggressive = false;
  p.foe = -1;
  p.activity = Activity.Holding;
  p.path = [];
  // A resident waits for the player's next order; a tree child goes back to its work at once.
  p.until = now + (isTreeBorn(p) ? autoResume : residentWait);
}
export function resumeOrder(this: OrderTown, p: Person): boolean {
  if (p.stressRecovery || p.faction !== this.controlFaction) return false;
  if (p.task === Activity.Idle) return false;
  const gate = targetedDungeon(p);
  if (gate >= 0 && !dungeonAttackProblem(this, gate)) {
    p.activity = Activity.Fighting;
    return true;
  }
  if (p.approachingOrder && distance(p.position, p.goal) > f(.2)) {
    if (this.walkTo(p, p.goal)) p.activity = Activity.Moving;
    return true;
  }
  if (p.task === Activity.Fighting && p.attackPerson >= 0) {
    const target = this.person(p.attackPerson);
    if (target && target.health > 0 && target.activity !== Activity.Leaving) { p.activity = Activity.Fighting; return true; }
  }
  const wait = (): void => {
    p.activity = Activity.Holding;
    p.path = [];
    p.until = this.time + 1;
  };
  if (p.task === Activity.Moving || p.task === Activity.Holding) {
    if (distance(p.position, p.goal) > f(0.2)) {
      if (!this.walkTo(p, p.goal)) wait();
      else {
        p.activity = Activity.Moving;
        p.target = -1;
        if (!p.moving()) this.arrive(p);
      }
    } else finishMove(p, this.time);
    return true;
  }
  const foe = p.attackPerson < 0 ? this.creature(p.taskSite) : null;
  if (p.task === Activity.Fighting && foe && foe.health > 0 && !foe.insideLair) {
    p.foe = p.taskSite;
    p.activity = Activity.Fighting;
    return true;
  }
  const construction = p.task === Activity.Building || p.task === Activity.Roadwork;
  if (p.carrying > 0 && !construction && !this.keepCargo(p)) {
    if (!this.haulCargo(p)) {
      // A completed gather order cannot wait forever for a depot that does not
      // exist yet. Retain the cargo for the next automatic construction task.
      p.autoMode = true; p.ordered = false; p.task = Activity.Idle; p.taskSite = -1;
      wait(); p.until = this.time + 1;
    }
    return true;
  }
  const start = (activity: Activity, target: number, at: Point): void => {
    if (!this.walkTo(p, at)) {
      wait();
      return;
    }
    p.activity = activity;
    p.target = target;
    if (!p.moving()) this.arrive(p);
  };
  switch (p.task) {
    case Activity.Felling:
    case Activity.Mining: {
      const stone = p.task === Activity.Mining,
        x = p.taskSite % this.world.width(),
        y = Math.trunc(p.taskSite / this.world.width()),
        product = this.world.inside(x, y) ? harvestProduct(this.world, x, y, stone) : stone ? Product.Stone : Product.Wood,
        exists =
          p.taskSite >= 0 &&
          this.world.inside(x, y) &&
          (stone ? mining.deposit(this.world, x, y) : this.world.at(x, y).trees > 0);
      if (exists && this.harvest(p, p.taskSite, product)) return true;
      if (p.ordered || !p.autoMode) {
        if (exists) {
          wait();
          return true;
        }
        break;
      }
      if (this.startHarvest(p, p.goal, f(3.5), product)) return true;
      if (this.resourceNearby(p.goal, f(3.5), product)) {
        wait();
        return true;
      }
      break;
    }
    case Activity.Building: {
      const place = this.site(p.taskSite);
      if (place && (!place.built() || place.health < 1)) {
        if (p.carrying && this.prepareConstruction(p, Activity.Building, place.id)) return true;
        const tree = this.constructionTree(p, Activity.Building, place.id);
        if (tree >= 0) {
          if (!this.fellTree(p, tree)) wait();
          return true;
        }
        if (!place.built() && this.prepareConstruction(p, Activity.Building, place.id)) return true;
        start(Activity.Building, place.id, buildingWorkSpot(this,p,place));
        return true;
      }
      if (p.carrying && !this.keepCargo(p) && this.haulCargo(p)) return true;
      if (!p.carrying && this.collectConstructionSurplus(p, Activity.Building, p.taskSite)) return true;
      break;
    }
    case Activity.Roadwork: {
      if (!digsRoads(p)) break;
      const wanted = this.network.road(p.taskSite);
      if (wanted && (wanted.built < 1 || wanted.paving >= 0 || wanted.wear > 0)) {
        const road = this.network.road(this.roadWorkTargetFor(p));
        if (road) {
          if (p.carrying && this.prepareConstruction(p, Activity.Roadwork, road.id)) return true;
          const spot = roadWorkSpot(this,p,road),
            atFront = distance(p.position, spot) <= roadLayReach,
            // At the front only the tree that stops it counts: with the way free they lay on. The trees near by are
            // for whoever is out ahead already, or cannot lay because the stopping tree is in a mate's hand.
            stopping = atFront ? this.constructionTree(p, Activity.Roadwork, road.id, true) : -1;
          if (stopping >= 0 && this.fellTree(p, stopping, spot)) return true;
          const tree = atFront && stopping < 0 ? -1 : this.constructionTree(p, Activity.Roadwork, road.id);
          if (tree >= 0 && this.fellTree(p, tree, spot)) return true;
          // A tree nobody can get at for now is tried again in a moment, and whoever is out ahead waits there for
          // the last one in a mate's hand. At the front they wait for it in their place.
          if (tree >= 0 && !(atFront && this.folk.some((other) => other.id !== p.id && other.activity === Activity.Felling && other.tree === tree)))
            wait();
          else if (!this.prepareConstruction(p, Activity.Roadwork, road.id)) {
            if (waitsForFront(road, spot, p.position)) {
              p.path = [];
              p.activity = Activity.Roadwork;
              p.target = road.id;
            } else start(Activity.Roadwork, road.id, spot);
          }
        } else wait();
        return true;
      }
      if (p.carrying && !this.keepCargo(p) && this.haulCargo(p)) return true;
      if (!p.carrying && this.collectConstructionSurplus(p, Activity.Roadwork, p.taskSite)) return true;
      break;
    }
    case Activity.Working: {
      const place = this.site(p.taskSite);
      if (place && place.built() && p.job === place.id) {
        start(Activity.Working, place.id, buildingWorkSpot(this,p,place));
        return true;
      }
      break;
    }
    case Activity.Fighting: {
      const target = p.attackPerson < 0 ? this.creature(p.taskSite) : null;
      if (target && target.health > 0 && !target.insideLair) {
        p.foe = p.taskSite;
        p.activity = Activity.Fighting;
        return true;
      }
      break;
    }
    default:
      break;
  }
  p.autoMode = true;
  p.hunting = false; p.attackPerson = -1;
  p.task = Activity.Idle;
  p.taskSite = -1;
  p.ordered = false;
  p.aggressive = false;
  wait();
  return true;
}
