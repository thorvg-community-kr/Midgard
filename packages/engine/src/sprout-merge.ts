// An experiment behind the `merge` switch (`experiments.ts`). The user, 2026-12-01: "a unit level-up system (a merge
// system: 4 of the same unit -> one strengthened unit, and so on ...) / with the merge system, each single unit matters
// more?", then "Merge -> automatic." Once a second the four tree children of one kind and one tier that stand tightest
// together, all at rest from any blow or stroke and none bringing a site its material, become one of the next tier:
// the three are drawn into the one standing most in their middle. A tier is kept in `Person.level`, which a tree child
// never used, so nothing new is saved and an older save loads as the first tier.
import { experiment } from './experiments';
import { distance, type Point } from './geometry';
import { putDown, releaseClaim } from './ground-loads';
import { odinOf } from './odin-identity';
import { settleUnitStats } from './odin-perks';
import { Activity, type Person } from './person';
import { isTreeBorn, sproutTier, tierRules } from './sprout-rules';
import { swinging } from './swing';
import type { Town } from './town';
import type { TownState } from './town-state';
import { unitTypeOf, type UnitType } from './unit-types';
import { activeWorkStroke } from './work-stroke';

export const mergeRules = {
  /** The highest tier. */
  most: tierRules.most,
  /** Tiles every one of the four may stand from their middle. */
  reach: 1.6,
  /** Seconds between looks for four to merge. */
  every: 1,
  /** A tier's factors on its unit's own health and blow, work and the units it carries, by tier. */
  health: [1, 1, 4.5, 20],
  blow: [1, 1, 4.5, 20],
  work: [1, 1, 4, 16],
  carries: [1, 1, 4, 16],
  /** Only a unit at least this whole merges. */
  whole: 0.5,
};
export { sproutTier };
/** One merge as the picture plays it: the three drawn in, from where they stood, into the one that rose. */
export interface Merge {
  at: number;
  keeper: number;
  tier: number;
  absorbed: { id: number; from: Point }[];
}
const merges = new WeakMap<TownState, Merge[]>(),
  lookAt = new WeakMap<TownState, number>();
/** The merges of the last two seconds. Not saved. */
export const recentMerges = (town: TownState): readonly Merge[] => merges.get(town) ?? [];

const busy = new Set([Activity.DeliveringMaterials, Activity.FetchingMaterials]);
function ready(town: Town, p: Person): boolean {
  return (
    isTreeBorn(p) && p.health >= mergeRules.whole && p.downedAt < 0 && !p.inside && p.faction === town.controlFaction &&
    sproutTier(p) < mergeRules.most && !swinging(p, town.time) && !activeWorkStroke(p, town.time) && !busy.has(p.activity)
  );
}
/** Once a tick: every second, merges every four of a kind and tier that stand tight together. */
export function stepMerges(town: Town): void {
  if (!experiment('merge') || town.combatField || town.titleShowcase || !odinOf(town)) return;
  const due = lookAt.get(town) ?? town.time;
  if (town.time < due) return;
  lookAt.set(town, town.time + mergeRules.every);
  const kept = (merges.get(town) ?? []).filter((m) => town.time - m.at < 2);
  merges.set(town, kept);
  const groups = new Map<string, Person[]>();
  for (const p of town.folk) {
    if (!ready(town, p)) continue;
    const key = `${unitTypeOf(p)}:${sproutTier(p)}`;
    const list = groups.get(key);
    if (list) list.push(p);
    else groups.set(key, [p]);
  }
  for (const [key, list] of groups) {
    const used = new Set<number>();
    for (;;) {
      const four = tightest(list.filter((p) => !used.has(p.id)));
      if (!four) break;
      for (const p of four) used.add(p.id);
      kept.push(mergeFour(town, four, key.split(':')[0] as UnitType));
    }
  }
}
/** The four standing tightest together within `mergeRules.reach` of their middle, the one most central first. */
function tightest(list: Person[]): Person[] | null {
  if (list.length < 4) return null;
  let best: Person[] | null = null,
    spread = Infinity;
  for (const p of list) {
    const near = list
      .map((q) => ({ q, d: distance(p.position, q.position) }))
      .filter(({ d }) => d <= mergeRules.reach * 2)
      .sort((a, b) => a.d - b.d || a.q.id - b.q.id)
      .slice(0, 4);
    if (near.length < 4) continue;
    const four = near.map(({ q }) => q),
      middle = { x: four.reduce((s, q) => s + q.position.x, 0) / 4, y: four.reduce((s, q) => s + q.position.y, 0) / 4 },
      far = Math.max(...four.map((q) => distance(q.position, middle)));
    if (far > mergeRules.reach || far >= spread) continue;
    spread = far;
    best = four.sort((a, b) => distance(a.position, middle) - distance(b.position, middle) || a.id - b.id);
  }
  return best;
}
function mergeFour(town: Town, four: Person[], _type: UnitType): Merge {
  const [keeper, ...rest] = four,
    gone = new Set(rest.map((p) => p.id));
  for (const p of rest) {
    putDown(town, p);
    releaseClaim(town, p);
    p.health = -1;
  }
  town.band.members = town.band.members.filter((id) => !gone.has(id));
  keeper.level = sproutTier(keeper) + 1;
  keeper.health = 1;
  settleUnitStats(town, keeper);
  return { at: town.time, keeper: keeper.id, tier: keeper.level, absorbed: rest.map((p) => ({ id: p.id, from: { ...p.position } })) };
}
