import { canControl } from './faction';
import type { Town } from './town';
import { Person, Race, Role, Activity } from './person';
import { add, distance, normalized, point, rotated, scale, sub, type Point } from './geometry';
import { f32 as f } from './numeric';
import type { Road } from './road-network';
import { outScouting, scoutForSites } from './sprout-scouting';
import { packTotal } from './carried-resources';
import { refuge, homeRules, ownHome } from './own-home';
import { bounded } from './play-area';
import { idleAbout, leisureRules } from './unit-leisure';
import { automaticConstructionAllowed, hasUnfinishedRoadwork, registerAutomaticConstruction, startAutomaticConstruction, waitingForAutoWork } from './automatic-work';

export function orderAutomatic(this: Town, ids: number[]): void {
  for (const p of this.folk) {
    if (!canControl(p, this.controlFaction) || !ids.includes(p.id)) continue;
    p.autoMode = true;
    p.holding = false;
    p.ordered = p.approachingOrder = p.hunting = false;
    p.task = Activity.Idle; p.taskSite = p.supplyTarget = p.attackPerson = p.foe = p.tree = -1;
    p.supplyRoad = false; p.path = []; p.activity = Activity.Idle; p.until = this.time;
    p.scheduleAt = this.time + .5;
    this.scheduleAutomatic(p);
  }
}

// The settlement's work has one entry point. An active enemy interrupts everything; direct targets otherwise run to
// completion. Auto keeps a construction/supply chain intact, and selects roads before buildings.
/** A road its crew will finish before this resident could walk there is not worth setting out for. */
function roadWorthJoining(town: Town, p: Person, road: Road): boolean {
  if (road.built >= 1 || road.materials.limit() < 1) return true;
  const crew = town.folk.filter(
    (other) =>
      other.id !== p.id &&
      other.health > 0 &&
      other.task === Activity.Roadwork &&
      (other.taskSite === road.id || other.target === road.id),
  ).length;
  if (!crew) return true;
  const remaining = ((1 - road.built) * Math.max(1, road.length())) / (0.32 * 0.7 * crew);
  return remaining > distance(p.position, road.workPoint()) + 2;
}
/** The items in order of how near they are to `to`, the nearest first (equals keep their order). */
function nearestFirst<T>(items: T[], at: (item: T) => Point, to: Point): T[] {
  if (items.length < 2) return items;
  return items.map((item, i) => ({ item, i, d: distance(at(item), to) })).sort((a, b) => a.d - b.d || a.i - b.i).map((e) => e.item);
}
/** A reach that takes in the whole play area (`startHarvest` keeps to its box); none in a town without bounds. */
const anywhere = (town: Town): number => (bounded(town) ? Math.hypot(town.world.width(), town.world.height()) : 0);
export function scheduleAutomatic(this: Town, p: Person): boolean {
  if (p.role !== Role.Resident || p.health <= 0 || p.activity === Activity.Leaving) return false;
  if (p.faction !== this.controlFaction) return false;
  if (p.activity === Activity.Fighting) return true;
  if (hasUnfinishedRoadwork(this, p)) {
    // Keep the requested road through clearing, fetching and delivery, including
    // a connected prerequisite road. Also recover old saves suspended in care.
    if ([Activity.Idle, Activity.Holding, Activity.WaitingMaterials].includes(p.activity)) this.resumeOrder(p);
    return true;
  }
  const directWork = p.ordered && p.task === Activity.Working;
  if ((p.ordered && !directWork) || p.approachingOrder) return true;
  if (!p.autoMode && !directWork) return false;
  if (waitingForAutoWork(p, this.time)) return true;
  if (directWork) {
    const job = this.building(p.taskSite);
    // Keep gathering inputs, output delivery and temporary care in the same
    // workplace transaction. Completion of care resumes it, even after dark.
    if (!job?.built() || p.job !== job.id || [Activity.Idle, Activity.Holding].includes(p.activity))
      this.resumeOrder(p);
    return true;
  }

  const buildingTask = p.task === Activity.Building ? this.building(p.taskSite) : null;
  if (buildingTask && (!buildingTask.built() || buildingTask.health < 1)) {
    // Nobody waits for materials any more; one who did in an older save takes the site up again, or leaves it, at once.
    if ([Activity.Idle, Activity.Holding, Activity.WaitingMaterials].includes(p.activity)) this.resumeOrder(p);
    return true;
  }
  if (p.task === Activity.Building || p.task === Activity.Roadwork) {
    if (this.resumeOrder(p) && Number(p.task) !== Activity.Idle) return true;
  }
  if (p.activity === Activity.Collecting || p.activity === Activity.Hauling) return true;
  // A tree child with its one takes it to the stores (an older save's may hold more in its pack).
  if ((p.carrying > 0 || (p.race === Race.TreeBorn && packTotal(p) > 0)) && !this.keepCargo(p) && this.haulCargo(p)) return true;
  const automatic = (accepted: boolean): boolean => {
    if (accepted) {
      registerAutomaticConstruction(this, p, p.task, p.taskSite);
      p.ordered = false;
    }
    return accepted;
  };
  // A tree child with a home of its own takes the work nearest that home first (the user: "Units should act based on
  // their own home."); one without takes it in the order it was asked for.
  const home = ownHome(this, p),
    door = home?.door() ?? null;
  // A laid road is taken up to mend only once it is torn, by one tree child at a time, as a building is: the horde's feet
  // wear every road it crosses a little all through the battle, wear that changes nothing until the road is torn, and
  // every worker went to mend it and stood there while the stores stood still.
  const mender = (road: Road): boolean =>
    this.folk.some((q) => q !== p && q.health > 0 && q.task === Activity.Roadwork && q.taskSite === road.id);
  let roads = this.network.roads().filter((road) => road.built < 1 || road.paving >= 0 || (road.wear >= 1 && !mender(road))),
    sites = this.placed.filter((b) => !b.built() || b.health < 1);
  if (door) {
    roads = nearestFirst(roads, (road) => road.workPoint(), door);
    sites = nearestFirst(sites, (b) => b.door(), door);
  }
  for (const road of roads)
    if (automaticConstructionAllowed(this,p,Activity.Roadwork,road.id) && roadWorthJoining(this, p, road) && automatic(this.orderRoadwork([p.id], road.id))) return true;
  // A standing building is mended by one tree child at a time; when it leaves, the next free one takes it (the user,
  // 2026-12-02: "only one gets assigned to repair per building. When that place is empty, one is assigned again"), so
  // the rest keep gathering.
  const mending = (b: (typeof sites)[number]): boolean =>
    b.built() && this.folk.some((q) => q !== p && q.health > 0 && q.task === Activity.Building && q.taskSite === b.id);
  for (const b of sites)
    if (!mending(b) && automaticConstructionAllowed(this,p,Activity.Building,b.id) && automatic(this.orderBuild([p.id], b.id)) && startAutomaticConstruction(this, p)) return true;

  // The selected resource is a finite transaction: gather, deliver, then reevaluate.
  if (p.task === Activity.Felling || p.task === Activity.Mining) {
    if (p.activity === p.task) return true;
    if (this.resumeOrder(p) && Number(p.task) !== Activity.Idle) return true;
  }
  const job = p.job < 0 ? null : this.building(p.job);
  if (job?.built()) {
    if (p.task !== Activity.Working || p.taskSite !== job.id) {
      p.task = Activity.Working; p.taskSite = job.id; p.activity = Activity.Idle;
    }
    if (p.activity === Activity.Working || ((p.activity === Activity.Felling || p.activity === Activity.Mining) && p.tree >= 0)) return true;
    return this.resumeOrder(p);
  }
  if (p.task !== Activity.Idle) { p.task = Activity.Idle; p.taskSite = -1; p.tree = -1; p.path = []; p.activity = Activity.Idle; }
  if (outScouting(this, p)) return true;
  // Round its home first, then where it stands.
  if (door && this.startHarvest(p, door, homeRules.work)) {
    p.task = p.activity; p.taskSite = p.tree; p.goal = { ...door }; return true;
  }
  if (this.startHarvest(p, p.position, 5)) {
    p.task = p.activity; p.taskSite = p.tree; p.goal = { ...p.position }; return true;
  }
  // A tree child no longer wanders until something comes within reach: before it takes its leisure it looks farther.
  // Nothing even there: anywhere it may go, before its leisure, so that the workers never stand about while what lies
  // round the homes is felled and quarried bare and the rest of the shore still stands.
  if (p.race === Race.TreeBorn && (this.startHarvest(p, p.position, leisureRules.seek) || this.startHarvest(p, p.position, anywhere(this)))) {
    p.task = p.activity; p.taskSite = p.tree; p.goal = { ...p.position }; return true;
  }
  // Keep an existing wander route until its destination; reevaluation never
  // creates a fresh random waypoint every half second.
  if (p.moving() || this.time < p.until) return true;
  if (p.race === Race.TreeBorn && scoutForSites(this, p)) {
    p.activity = Activity.Idle;
    return true;
  }
  // With nothing to do a tree child is at its leisure: in its home or loose about it, one without a home about where it
  // stands, never drawn to the fire (`unit-leisure.ts`).
  if (p.race === Race.TreeBorn) {
    // One without a home idles where it stands while that is within a few tiles of the settlement (a fire or a home),
    // else comes in that far, so that the work round the settlement finds it: never into a ring at the fire.
    const settlement = door ? null : refuge(this, p.position),
      off = settlement ? distance(p.position, settlement.center) : 0,
      near = settlement && off > leisureRules.settlement
        ? add(settlement.center, scale(sub(p.position, settlement.center), leisureRules.settlement / off))
        : null;
    idleAbout(this, p, door ?? near, home, true);
    p.until = this.time + 1;
    return true;
  }
  const anchor = door ?? refuge(this, p.position, true)?.door() ?? p.position,
    leash = door ? homeRules.back : 10;
  p.activity = Activity.Idle; p.until = this.time + 3;
  for (let attempt = 0; attempt < 8; ++attempt) {
    const angle = f(this.roll() * f(6.2831853)), radius = f(2 + f(this.roll() * f(2.5)));
    let goal = add(p.position, rotated(point(radius, 0), angle));
    if (distance(goal, anchor) > leash) goal = add(anchor, scale(normalized(sub(goal, anchor)), Math.min(4, leash - 1)));
    goal = this.grid.nearestWalkable(goal);
    if (distance(goal, p.position) >= .8 && this.walkTo(p, goal)) break;
  }
  return true;
}
