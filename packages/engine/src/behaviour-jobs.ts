// The small jobs a tree child takes up by itself outside the settlement's scheduler: picking up a load that lies on
// the ground, and gathering what is at hand round Odin. A job knows its target, how near it must stand and when it is done.
import type { Product } from './building-catalog';
import { claimLoad, claimOf, pickUp, releaseClaim } from './ground-loads';
import { Mode, type GroundLoad } from './behaviour-state';
import { isTreeBorn } from './sprout-rules';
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
/** Tiles round a load Odin left out of his reach within which a free tree child is sent for it. */
const sendReach = 12;
/** Free for a load: at the base, empty-handed, about no site or road, and idle, wandering or on its way to a tree or rock. */
function freeFor(town: Town, p: Person): boolean {
  if (!isTreeBorn(p) || p.health <= 0 || p.carrying > 0 || p.ordered || town.band.has(p.id)) return false;
  if (town.behaviour.modes.get(p.id) !== Mode.Work || claimOf(town, p)) return false;
  if (p.task === Activity.Felling || p.task === Activity.Mining) return p.activity === p.task && p.moving();
  return p.task === Activity.Idle && (p.activity === Activity.Idle || p.activity === Activity.Moving);
}
/**
 * What Odin fells or mines himself lies at its foot; out of his reach it is not drawn in, so the nearest free tree child
 * within `sendReach` is sent for it at once rather than felling more. One pass over the folk for each such felling.
 */
export function sendGleaner(town: Town, load: GroundLoad): boolean {
  let best: Person | null = null,
    gap = sendReach;
  for (const p of town.folk) {
    const d = distance(p.position, load.at);
    if (d < gap && freeFor(town, p)) [best, gap] = [p, d];
  }
  return !!best && !!gleanJob(town, best, load.at, 0.01, load.product);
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
