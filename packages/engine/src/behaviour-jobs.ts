// The small jobs a tree child takes up by itself outside the settlement's scheduler: picking up a load that lies on
// the ground, and gathering what is at hand round Odin. A job knows its target, how near it must stand and when it is done.
import type { Product } from './building-catalog';
import { claimLoad, claimOf, pickUp, releaseClaim } from './ground-loads';
import { distance, type Point } from './geometry';
import { Activity, type Person } from './person';
import type { Town } from './town';

export interface Job {
  kind: 'glean' | 'gather';
  /** A ground load's id, or the map cell of a tree or a rock. */
  target: number;
  /** Where the work is. */
  at: Point;
  /** How near the worker must stand. */
  reach: number;
}
/** Tiles from a load at which it can be picked up. */
const pickReach = 0.45;
const working = (p: Person): boolean =>
  p.activity === Activity.Felling || p.activity === Activity.Mining || p.activity === Activity.Collecting;
/**
 * Claims the nearest free load (of `product`, if given) within `reach` of `around` and walks to it. A builder `keeps`
 * its site: what it picks up it then brings there.
 */
export function gleanJob(town: Town, p: Person, around: Point, reach: number, product?: Product, keeps = false): Job | null {
  const load = claimLoad(town, p, around, reach, product);
  if (!load) return null;
  if (distance(p.position, load.at) > pickReach && !town.walkTo(p, load.at)) {
    releaseClaim(town, p);
    return null;
  }
  if (!keeps) p.task = Activity.Idle;
  p.activity = p.moving() ? Activity.Moving : Activity.Idle;
  p.target = p.tree = -1;
  return { kind: 'glean', target: load.id, at: { ...load.at }, reach: pickReach };
}
/** Fells or mines the nearest free tree or rock within `reach` of `around`. The pack keeps what it gets. */
export function gatherJob(town: Town, p: Person, around: Point, reach: number): Job | null {
  if (!town.startHarvest(p, around, reach)) return null;
  p.goal = { ...around };
  return { kind: 'gather', target: p.tree, at: { ...around }, reach };
}
/** The job a unit is about, read from its fields: a claim is a glean, a harvest under way is a gather. */
export function jobOf(town: Town, p: Person): Job | null {
  const load = claimOf(town, p);
  if (load) return { kind: 'glean', target: load.id, at: load.at, reach: pickReach };
  return working(p) ? { kind: 'gather', target: p.tree, at: p.goal, reach: 0 } : null;
}
/** Advances a job one tick. False when it is done, or can go no further. */
export function stepJob(town: Town, p: Person, job: Job): boolean {
  if (job.kind === 'gather') return working(p) || p.moving();
  const load = claimOf(town, p);
  if (!load) return false;
  if (distance(p.position, load.at) <= job.reach) {
    pickUp(town, p, load);
    p.activity = Activity.Idle;
    p.path = [];
    p.until = town.time;
    return false;
  }
  if (!p.moving() && !town.walkTo(p, load.at)) {
    releaseClaim(town, p);
    return false;
  }
  p.activity = Activity.Moving;
  return true;
}
