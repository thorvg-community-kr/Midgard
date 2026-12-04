// Direct translation of native game_commands.cpp.
import type { GameInputApp } from './game-input';
import { isOdin } from '../../../../packages/engine/src/odin-identity';
import { type Point, distance } from '../../../../packages/engine/src/geometry';
import { Activity } from '../../../../packages/engine/src/person';
import { treePosition } from '../../../../packages/engine/src/world-map';
import * as mining from '../../../../packages/engine/src/mining';
import { cachedWorldHit } from './world-targets';
import { roadShovel } from '../../../../packages/engine/src/equipment';
import { newbornHeld } from '../../../../packages/engine/src/newborn-pose';
import { callOf } from '../../../../packages/engine/src/merge-calls';
import { canControl, isPlayerBuilding, belongsToFaction } from '../../../../packages/engine/src/faction';
import {
  automaticConstructionAllowed,
  registerAutomaticConstruction,
  startAutomaticConstruction,
  waitingForAutoWork,
} from '../../../../packages/engine/src/automatic-work';
export interface GameCommandApp extends GameInputApp {
  dispatchWork(force?: boolean): void;
}
function interruptible(activity: Activity): boolean {
  return [
    Activity.Idle,
    Activity.Moving,
    Activity.Holding,
    Activity.Building,
    Activity.Roadwork,
    Activity.Working,
    Activity.Hauling,
    Activity.Felling,
    Activity.Mining,
    Activity.Collecting,
  ].includes(activity);
}
// These compatibility helpers inspect the same frontmost presented hit. They
// must never search behind a different object or revive a rejected broad hit.
export function buildingAtScreen(this: GameCommandApp, screen: Point): number {
  const hit = cachedWorldHit(this, screen);
  return hit?.kind === 'building' ? hit.id : -1;
}
export function queueWork(this: GameCommandApp, activity: Activity, target: number): void {
  const existing = this.workQueue.find((work) => work.activity === activity && work.target === target);
  if (!existing) this.workQueue.push({ activity, target, serial: ++this.workSerial });
  else existing.serial = ++this.workSerial;
  this.dispatchWork(true);
}
export function dispatchWork(this: GameCommandApp, force = false): void {
  if (!force && this.town.clock() >= this.lastDispatch && this.town.clock() - this.lastDispatch < 0.2) return;
  this.lastDispatch = this.town.clock();
  for (let index = 0; index < this.workQueue.length;) {
    const work = this.workQueue[index];
    let where: Point | null = null,
      done = false;
    if (work.activity === Activity.Building) {
      const place = this.town.building(work.target);
      done = !place || !isPlayerBuilding(place) || (place.built() && place.health >= 1);
      if (place) where = place.door();
    } else if (work.activity === Activity.Roadwork) {
      const road = this.town.roads().road(work.target);
      done = !road || !belongsToFaction(road) || (road.built >= 1 && road.paving < 0 && road.wear <= 0);
      where = this.town.roadWorkPosition(work.target);
    } else {
      const map = this.town.map(),
        x = work.target % map.width(),
        y = Math.trunc(work.target / map.width()),
        stone = work.activity === Activity.Mining;
      done =
        work.target < 0 || !map.inside(x, y) || (stone ? !mining.deposit(map, x, y) : !map.at(x, y).trees);
      if (!done) where = stone ? mining.position(x, y) : treePosition(map, x, y, map.at(x, y).trees - 1);
    }
    if (done) {
      this.workQueue.splice(index, 1);
      continue;
    }
    const assigned = this.town
        .people()
        .some(
          (p) =>
            canControl(p) &&
            p.activity !== Activity.Leaving &&
            p.task === work.activity &&
            p.taskSite === work.target,
        ),
      clicked = force && work.serial === this.workSerial,
      candidates: { busy: boolean; gap: number; worker: number }[] = [];
    if (where && !assigned)
      for (const p of this.town.people()) {
        if (!canControl(p)) continue;
        // Odin joins a site only when the player has him act on it.
        if (isOdin(p)) continue;
        // The player can lay a road in the same frame its builder finishes a building.
        if (clicked && work.activity === Activity.Roadwork && p.ordered && p.task === Activity.Building && roadShovel(p)) {
          const site = this.town.building(p.taskSite);
          if (site?.built() && site.health >= 1 && p.activity === Activity.Building) this.town.resumeOrder(p);
        }
        if (p.ordered) continue;
        if (newbornHeld(this.town, p)) continue;
        // Answering a call to merge: taken for a site, it would be called back the next tick, and back and forth.
        if (callOf(this.town, p.id)) continue;
        if (!clicked && waitingForAutoWork(p, this.town.time)) continue;
        if (
          (work.activity === Activity.Building || work.activity === Activity.Roadwork) &&
          !automaticConstructionAllowed(this.town, p, work.activity, work.target)
        )
          continue;
        // A newly queued site must not abandon an unfinished construction job.
        // Explicit commands to selected residents still replace their orders.
        const building = p.task === Activity.Building ? this.town.building(p.taskSite) : null;
        const road = p.task === Activity.Roadwork ? this.town.roads().road(p.taskSite) : null;
        if (
          (building && (!building.built() || building.health < 1)) ||
          (road && (road.built < 1 || road.paving >= 0 || road.wear > 0))
        )
          continue;
        // Finish care and an active delivery before accepting another request.
        // Blocked cargo can accompany construction: prepareConstruction deposits
        // it in the site's material inventory, preserving it even with full storage.
        if (
          p.recoveringRest ||
          p.recoveringHealth ||
          p.activity === Activity.Collecting ||
          p.activity === Activity.Hauling ||
          (p.carrying > 0 &&
            ((work.activity !== Activity.Building && work.activity !== Activity.Roadwork) ||
              this.town.cargoStorage(p.position, p.carriedProduct)))
        )
          continue;
        const idle = !p.moving() && (p.activity === Activity.Idle || p.activity === Activity.Holding);
        // A pending player request outranks routine automatic work, including
        // after a meal or delivery. Admission makes an ordered assignment, so
        // later dispatches cannot repeatedly replace the chosen target.
        if (idle || ((clicked || p.autoMode) && interruptible(p.activity)))
          candidates.push({ busy: !idle, gap: distance(p.position, where), worker: p.id });
      }
    candidates.sort((a, b) => Number(a.busy) - Number(b.busy) || a.gap - b.gap || a.worker - b.worker);
    for (const { worker } of candidates) {
      const started =
        work.activity === Activity.Building
          ? this.town.orderBuild([worker], work.target)
          : work.activity === Activity.Roadwork
            ? this.town.orderRoadwork([worker], work.target)
            : work.activity === Activity.Mining
              ? this.town.orderMine([worker], work.target)
              : this.town.orderChop([worker], work.target);
      if (started) {
        const p = this.town.person(worker);
        if (p && (work.activity === Activity.Building || work.activity === Activity.Roadwork)) {
          registerAutomaticConstruction(this.town, p, work.activity, work.target);
          // One who could do nothing there is free again at once; the next candidate is asked.
          if (!startAutomaticConstruction(this.town, p)) continue;
        }
        break;
      }
    }
    ++index;
  }
}
