import { TownState } from './town-state';
import { Road } from './road-network';
import { Building } from './town-models';
import { Structure } from './building-catalog';
import { Point, distance, closestOnSegment } from './geometry';
import { f32 as f } from './numeric';
import { Activity, type Person } from './person';
export interface RoadConstructionTown extends TownState { settlementAt(at: Point): number; roadReady(id: number): boolean; roadWorkTarget(id: number): number; }
function atBuilding(town: RoadConstructionTown, road: Road, at: Point): Building | undefined {
  return town.placed.find(b => b.faction === road.faction && b.health > 0 && b.kind !== Structure.Torch &&
    b.footprint().contains(at, Math.max(TownState.joinReach, 0.81)));
}
export function connectRoad(this: RoadConstructionTown, road: Road): boolean {
  if (road.line.length < 2) return false;
  const total = road.length();
  let walked = 0;
  for (let i = 0; i < road.line.length; ++i) {
    if (i) walked += distance(road.line[i - 1], road.line[i]);
    const building = atBuilding(this, road, road.line[i]);
    if (!building) continue;
    road.constructionStart = f(walked / total);
    road.parent = -1;
    road.village = this.settlementAt(building.center);
    return true;
  }
  let best = Infinity;
  walked = 0;
  for (let i = 0; i < road.line.length; ++i) {
    if (i) walked += distance(road.line[i - 1], road.line[i]);
    for (const parent of this.network.list) {
      if (parent.id === road.id || parent.faction !== road.faction) continue;
      let ancestor: Road | null = parent, depth = 0;
      while (ancestor && ancestor.id !== road.id && ancestor.parent >= 0 && depth++ < this.network.list.length)
        ancestor = this.network.road(ancestor.parent);
      if (!ancestor || ancestor.id === road.id || depth > this.network.list.length) continue;
      let along = 0;
      for (let j = 1; j < parent.line.length; ++j) {
        const start = parent.line[j - 1], end = parent.line[j], on = closestOnSegment(road.line[i], start, end);
        const gap = distance(road.line[i], on), at = f((along + distance(start, on)) / parent.length());
        along += distance(start, end);
        if (gap > TownState.joinReach) continue;
        const reached = this.roadReady(parent.id) && at >= parent.laidBegin() - 0.0001 && at <= parent.laidEnd() + 0.0001;
        const score = (reached ? 0 : 1000) + depth * 10 + gap;
        if (score >= best) continue;
        best = score;
        road.constructionStart = f(walked / total);
        road.parent = parent.id;
        road.parentAt = at;
        road.village = parent.village;
      }
    }
  }
  if (Number.isFinite(best)) return true;
  // A road need not join anything (the user, 2026-12-02: "road building -> it does not have to be connected"): one
  // that touches no building or road is laid from its first end.
  road.constructionStart = 0;
  road.parent = -1;
  road.village = this.settlementAt(road.line[0]);
  return true;
}
export function roadReady(this: RoadConstructionTown, id: number): boolean {
  let road = this.network.road(id);
  for (let depth = 0; road && depth <= this.network.list.length; ++depth) {
    if (road.built >= 1) return true;
    if (road.parent < 0) {
      const at = atBuilding(this, road, road.along(road.constructionStart));
      return at ? at.built() : true;
    }
    const parent = this.network.road(road.parent);
    if (!parent || parent.faction !== road.faction || parent.wear >= 1 || road.parentAt < parent.laidBegin() - 0.0001 ||
      road.parentAt > parent.laidEnd() + 0.0001 || distance(road.along(road.constructionStart), parent.along(road.parentAt)) > TownState.joinReach) return false;
    road = parent;
  }
  return false;
}
export function roadWorkTarget(this: RoadConstructionTown, id: number): number { let road = this.network.road(id); for (let depth = 0; road && depth <= this.network.roads().length; ++depth) { if (this.roadReady(road.id)) return road.id; road = this.network.road(road.parent); } return -1; }
/** A prerequisite is a committed work transaction, including its supply trips. */
export function roadWorkTargetFor(this: RoadConstructionTown, person: Person): number {
  const current = this.network.road(person.activity === Activity.Roadwork ? person.target : person.supplyRoad ? person.supplyTarget : -1);
  if (current && (current.built < 1 || current.paving >= 0 || current.wear > 0) && this.roadReady(current.id)) {
    let wanted = this.network.road(person.taskSite);
    for (let depth = 0; wanted && depth <= this.network.list.length; ++depth) {
      if (wanted.id === current.id) return current.id;
      wanted = this.network.road(wanted.parent);
    }
  }
  return this.roadWorkTarget(person.taskSite);
}
export function roadWorkPosition(this: RoadConstructionTown, id: number): Point | null { return this.network.road(this.roadWorkTarget(id))?.workPoint() ?? null; }
