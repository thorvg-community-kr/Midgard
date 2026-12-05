// When a tree child runs. The user, 2026-12-02: "And is there no running? Make them run when they're fighting or when a
// fight has ended, with a dust cloud." The figure already turns to its run clip, and its footfalls kick dust, when it
// goes fast enough (`world-sprouts.ts`, `footfall-dust.ts`); nothing went that fast. So a tree child going at a foe, to
// a place struck it defends, to its place in the formation as the day begins or after the player draws it again, and
// back to its work or home for a few seconds after a fight, goes at `runRules.pace` of its walk. Work, hauling and
// leisure stay a walk. Nothing is saved: a load forgets the fights just ended.
import { fleeingMark } from './danger-marks';
import { endingPlace } from './ending-row';
import { distance } from './geometry';
import { callOf } from './merge-calls';
import { slotOf, wayTo } from './night-roles';
import { Activity, type Person } from './person';
import { defending } from './settlement-defence';
import { isSprout } from './sprouts';
import type { Town } from './town';
import type { TownState } from './town-state';

export const runRules = {
  /** Times its walking pace a running tree child goes. */
  pace: 1.5,
  /** Seconds after a fight it still runs on its way back. */
  after: 4,
  /** Seconds after the player drew its place in the formation it runs to it. */
  redrawn: 8,
};
const fights = new WeakMap<TownState, Map<number, number>>();
/** Once a tick for a tree child at blows or going at a foe: when it last fought. */
export function noteFight(town: TownState, p: Person): void {
  let all = fights.get(town);
  if (!all) fights.set(town, (all = new Map()));
  all.set(p.id, town.time);
}
/** How much faster than its walk a tree child goes now: `runRules.pace` while it runs, else 1. */
export function runHurry(town: TownState, p: Person): number {
  if (!isSprout(p) || p.inside || !p.moving()) return 1;
  // To its place in the ending's row it runs (`ending-row.ts`).
  if (endingPlace(town, p)) return runRules.pace;
  // Out of a danger mark it runs (`danger-marks.ts`).
  if (fleeingMark(p)) return runRules.pace;
  // Called to merge, it runs to the meeting (`sprout-merge.ts`).
  if (callOf(town, p.id)) return runRules.pace;
  if (p.activity === Activity.Fighting || p.task === Activity.Fighting) return runRules.pace;
  const fought = fights.get(town)?.get(p.id);
  if (fought !== undefined && town.time - fought <= runRules.after) return runRules.pace;
  const t = town as Town;
  if (defending(t, p) || wayTo(town, p)) return runRules.pace;
  const slot = slotOf(town, p.id);
  if (slot?.placed !== undefined && town.time - slot.placed <= runRules.redrawn && distance(p.goal, slot.at) < 1) return runRules.pace;
  return 1;
}
/** Forgets units that are gone and fights long over. */
export function tidyRuns(town: TownState): void {
  const all = fights.get(town);
  if (!all?.size) return;
  for (const [id, at] of all) if (town.time - at > runRules.after) all.delete(id);
}
