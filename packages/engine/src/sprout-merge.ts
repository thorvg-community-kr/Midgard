// Merging fours (`experiments.ts`, the `merge` switch, on). The user, 2026-12-01: "a unit level-up system (a merge
// system: 4 of the same unit -> one strengthened unit, and so on ...)", then "Merge -> automatic."; after a day of it by
// hand: "change it back so that when enough troops have gathered, they merge -- but it needs a presentation; right now
// it just happens by chance" (2026-12-03). So four of one kind and tier are called together at a calm moment (no foe
// near any of them; in the day's battle only those without a place in the formation), run to the one standing most in
// their middle, stand in a ring round it a moment and fold into it (`stepMerges`, `stepMergeCall`, the calls in
// `merge-calls.ts`). A tier is kept in `Person.level`, which a tree child never used, so nothing new is saved and an
// older save loads as the first tier; a call is transient, and a load simply forgets it.
import { foldDeeds } from './unit-deeds';
import { preparing } from './battle-state';
import { free } from './after-fight';
import { callOf, callSpot, mergeCalls, type MergeCall } from './merge-calls';
import { creaturesNear } from './nearby-units';
import { odinOf } from './odin-identity';
import { battleNow } from './raid-rounds';
import { slotOf } from './night-roles';
import { experiment } from './experiments';
import { distance, type Point } from './geometry';
import { hash01 } from './numeric';
import { putDown, releaseClaim } from './ground-loads';
import { settleUnitStats } from './odin-perks';
import { Activity, type Person } from './person';
import { isTreeBorn, sproutTier, tierRules, tierWork } from './sprout-rules';
import { swinging } from './swing';
import type { Town } from './town';
import type { TownState } from './town-state';
import { unitType, unitTypeOf, type UnitType } from './unit-types';
import { varietyOf, warriorVarietyOf, workerVarietyOf } from './kind-varieties';
import { activeWorkStroke } from './work-stroke';

export const mergeRules = {
  /** How many of one kind and tier merge into one of the next: three (the user, 2026-12-03: "make merging 3: 3 → 1,
   * 3 → 1, 3 → 1, so nine in all for a third-tier merge"; it was four). */
  size: 3,
  /** The highest tier. */
  most: tierRules.most,
  /** Tiles every one of the four may stand from their middle. */
  reach: 1.6,
  /** Seconds between looks for four to merge. */
  every: 1,
  /** A tier's factors on its unit's own health and blow, work and the units it carries, by tier. A merged fighter is
   * worth a little more than the three (or nine) it was made from, never free power: one body stands fewer bites at
   * once than three, so its health and blow are under three times (`studies/merge/fight.ts`; with fours they were 3.5
   * and 10). Since 2026-12-06 well under: a merged unit takes one place of room, so 2.7 and 7.5 let a band of merged
   * units run away from the days. */
  health: [1, 1, 2.4, 5.5],
  blow: [1, 1, 2.4, 5.5],
  work: tierWork,
  carries: [1, 1, 3, 9],
  /** Only a unit at least this whole merges. */
  whole: 0.5,
  /** Seconds a merge is kept for the picture (`recentMerges`): the fold, the rise and the title over it. */
  shown: 3,
};
/** The call to merge, as the moment plays it. */
export const callRules = {
  /** Tiles from their middle the four may stand at to be called: a call never runs across the shore. */
  reach: 12,
  /** No foe within `calm` tiles of any of the four, or of where they meet, for a call to be given; one within `broken`
   * ends it. */
  calm: 10,
  broken: 7,
  /** Tiles from the keeper the three stand on, a ring round it. */
  ring: 0.9,
  /** Within this of its place in the ring a unit has come. */
  there: 0.1,
  /** Seconds to come before the call is given up, and how long its four are not called again after. */
  late: 14,
  rest: 20,
  /** Seconds from the ring closing to the rise of gilt and limewash, and to the fold into one. */
  rise: 0.45,
  fold: 1.05,
  /** Seconds the one that stood up stands still after the fold, its title over it. */
  stand: 2,
  /** Seconds after an automatic merge before the next call: one moment at a time. */
  gap: 2.5,
};
export { sproutTier };
/** One merge as the picture plays it: the three drawn in, from where they stood, into the one that rose. */
export interface Merge {
  at: number;
  keeper: number;
  tier: number;
  absorbed: { id: number; from: Point }[];
  /** The kind, for the words that tell it; a rise (`riseUp`) draws nothing in. */
  kind?: UnitType;
}
const merges = new WeakMap<TownState, Merge[]>();
/** The merges of the last few seconds (`mergeRules.shown`). Not saved. */
export const recentMerges = (town: TownState): readonly Merge[] => merges.get(town) ?? [];

const busy = new Set([Activity.DeliveringMaterials, Activity.FetchingMaterials]);
function ready(town: Town, p: Person): boolean {
  return (
    isTreeBorn(p) && p.health >= mergeRules.whole && p.downedAt < 0 && !p.inside && p.faction === town.controlFaction &&
    sproutTier(p) < mergeRules.most && !swinging(p, town.time) && !activeWorkStroke(p, town.time) && !busy.has(p.activity)
  );
}
function mergeFour(town: Town, four: Person[], kind: UnitType): Merge {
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
  foldDeeds(town, keeper.id, rest.map((p) => p.id));
  town.notify(`Merged: ${unitType(kind).name} rank ${rankWord(keeper.level)}`);
  return { at: town.time, keeper: keeper.id, tier: keeper.level, kind, absorbed: rest.map((p) => ({ id: p.id, from: { ...p.position } })) };
}
/** A tier as the player reads it: II, III. */
export const rankWord = (tier: number): string => ['I', 'I', 'II', 'III', 'IV'][tier] ?? String(tier);
const keepMerge = (town: TownState, merge: Merge): void => {
  const kept = (merges.get(town) ?? []).filter((m) => town.time - m.at < mergeRules.shown);
  kept.push(merge);
  merges.set(town, kept);
};
interface CallState {
  /** When the next automatic call may be given. */
  next: number;
  /** Units not called again before this time: their last call was given up. */
  resting: Map<number, number>;
}
const callStates = new WeakMap<TownState, CallState>();
const callState = (town: TownState): CallState => {
  let s = callStates.get(town);
  if (!s) callStates.set(town, (s = { next: town.time + mergeRules.every, resting: new Map() }));
  return s;
};
/** True while no foe stands within `reach` of `at`. */
function calmAt(town: Town, at: Point, reach = callRules.calm): boolean {
  for (const m of creaturesNear(town, at, reach)) {
    if (m.health <= 0 || distance(m.position, at) > reach) continue;
    if (m.animal === null || m.angry) return false;
  }
  return true;
}
/** What merges with what: the same kind, tier and weapon variety (the user, 2026-12-03: fighters merge only when their
 * weapon is the same: sword with sword, a skald with a skald, a fire mage with a fire mage); a woodcutter with a
 * woodcutter, a miner with a miner. */
export const mergeKey = (town: TownState, p: Person): string =>
  `${unitTypeOf(p)}:${warriorVarietyOf(p) ?? workerVarietyOf(p) ?? varietyOf(town, p) ?? ''}:${sproutTier(p)}`;
/** Whether `p` may be called now: ready, calm, answering no call, not resting from one, and in the day's battle
 * not holding a place in the formation (a call never pulls a unit out of a held line). */
function callable(town: Town, p: Person, byHand: boolean): boolean {
  if (!ready(town, p) || callOf(town, p.id) || !calmAt(town, p.position)) return false;
  if (!byHand && (callState(town).resting.get(p.id) ?? -Infinity) > town.time) return false;
  return byHand || !(battleNow(town) && slotOf(town, p.id));
}
/** Calls four: the keeper stands where it is, the three take the ring round it on the sides they come from. */
function call(town: Town, four: Person[], byHand: boolean): MergeCall | null {
  const [keeper, ...three] = four,
    spot = town.grid.nearestWalkable(keeper.position);
  if (!calmAt(town, spot)) return null;
  const angle = (p: Person) => Math.atan2(p.position.y - spot.y, p.position.x - spot.x);
  three.sort((a, b) => angle(a) - angle(b) || a.id - b.id);
  const base = angle(three[0]),
    ring = three.map((_, i) => {
      const a = base + (i * 2 * Math.PI) / three.length;
      return town.grid.nearestWalkable({ x: spot.x + Math.cos(a) * callRules.ring, y: spot.y + Math.sin(a) * callRules.ring });
    });
  const made: MergeCall = {
    kind: unitTypeOf(keeper), tier: sproutTier(keeper), keeper: keeper.id, three: three.map((p) => p.id), spot, ring,
    calledAt: town.time, ringAt: -1, byHand,
  };
  mergeCalls(town).push(made);
  return made;
}
/** The four of one list standing tightest together within `callRules.reach` of their middle, the most central first. */
function tightest(list: Person[]): Person[] | null {
  const n = mergeRules.size;
  if (list.length < n) return null;
  let best: Person[] | null = null,
    spread = Infinity;
  for (const p of list) {
    const four = list
      .map((q) => ({ q, d: distance(p.position, q.position) }))
      .sort((a, b) => a.d - b.d || a.q.id - b.q.id)
      .slice(0, n)
      .map(({ q }) => q);
    const middle = { x: four.reduce((s, q) => s + q.position.x, 0) / n, y: four.reduce((s, q) => s + q.position.y, 0) / n },
      far = Math.max(...four.map((q) => distance(q.position, middle)));
    if (far > callRules.reach || far >= spread) continue;
    spread = far;
    best = four.sort((a, b) => distance(a.position, middle) - distance(b.position, middle) || a.id - b.id);
  }
  return best;
}
/** Why a call ends before its fold, or null while it holds. */
function broken(town: Town, c: MergeCall): boolean {
  if (!experiment('merge')) return true;
  if (c.ringAt < 0 && town.time - c.calledAt > callRules.late) return true;
  const holding = battleNow(town);
  for (const id of [c.keeper, ...c.three]) {
    const p = town.person(id);
    if (!p || p.health <= 0 || p.downedAt >= 0 || p.inside || sproutTier(p) !== c.tier) return true;
    if (!c.byHand && holding && slotOf(town, id)) return true;
    if (!calmAt(town, p.position, callRules.broken)) return true;
  }
  return !calmAt(town, c.spot, callRules.broken);
}
/**
 * Once a tick: the calls under way go on (the four come, stand in the ring, fold into one), and at a calm moment, one
 * at a time, four of a kind and tier are called. Deterministic: the four are the tightest of their kind and tier, the
 * kinds in their order, ties by id.
 */
export function stepMerges(town: Town): void {
  const list = mergeCalls(town);
  const state = callState(town);
  for (const c of [...list]) {
    if (broken(town, c)) {
      list.splice(list.indexOf(c), 1);
      if (c.ringAt < 0 && town.time - c.calledAt > callRules.late)
        for (const id of [c.keeper, ...c.three]) state.resting.set(id, town.time + callRules.rest);
      for (const id of [c.keeper, ...c.three]) {
        const p = town.person(id);
        if (p && p.health > 0 && p.activity === Activity.Moving) free(town, p);
      }
      state.next = Math.max(state.next, town.time + callRules.gap);
      continue;
    }
    if (c.ringAt < 0) {
      const all = [c.keeper, ...c.three].every((id) => {
        const p = town.person(id)!;
        return distance(p.position, callSpot(c, id)) <= callRules.there;
      });
      if (all) c.ringAt = town.time;
      continue;
    }
    if (town.time < c.ringAt + callRules.fold) continue;
    list.splice(list.indexOf(c), 1);
    const four = [c.keeper, ...c.three].map((id) => town.person(id)!);
    keepMerge(town, mergeFour(town, four, c.kind));
    if (!c.byHand) state.next = Math.max(state.next, town.time + callRules.gap);
  }
  if (!experiment('merge') || town.combatField || town.titleShowcase || !odinOf(town)) return;
  if (list.some((c) => !c.byHand) || town.time < state.next) return;
  state.next = town.time + mergeRules.every;
  for (const [id, until] of state.resting) if (until <= town.time) state.resting.delete(id);
  const groups = new Map<string, Person[]>();
  for (const p of town.folk) {
    if (!isTreeBorn(p) || p.faction !== town.controlFaction || !callable(town, p, false)) continue;
    const k = mergeKey(town, p);
    const g = groups.get(k);
    if (g) g.push(p);
    else groups.set(k, [p]);
  }
  for (const k of [...groups.keys()].sort()) {
    const four = tightest(groups.get(k)!);
    if (four && call(town, four, false)) return;
  }
}
/**
 * Once a tick for a tree child answering a call: it runs to its place in the ring (`sprout-run.ts`) and stands there
 * until the fold. True while the call has it; the caller walks it.
 */
export function stepMergeCall(town: Town, p: Person): boolean {
  const c = callOf(town, p.id);
  if (!c) {
    // Just stood up: it stays a moment where it rose, so the merge is seen.
    const merged = merges.get(town)?.find((m) => m.keeper === p.id && m.kind && town.time - m.at < callRules.stand);
    if (!merged || !calmAt(town, p.position, callRules.broken)) return false;
    p.path = [];
    p.activity = Activity.Idle;
    return true;
  }
  const to = callSpot(c, p.id);
  if (distance(p.position, to) <= callRules.there) {
    p.path = [];
    p.activity = Activity.Idle;
    return true;
  }
  if (p.moving() && distance(p.goal, to) < 0.05) return true;
  free(town, p);
  if (!town.walkTo(p, to)) return false;
  p.goal = { ...to };
  p.activity = Activity.Moving;
  return true;
}
/**
 * The merge by hand, with the rounds on (the user, 2026-12-01: "Let's make the merge manual too, done when placing."):
 * a tree child dragged onto another of its kind and tier merges with it and the two nearest others of that kind and
 * tier, the unplaced first, at dawn (`battle-state.ts`). The merged unit is the one dragged onto, where it
 * stands, keeping its slot; the others' slots stand empty for their kind. 'merged', or why not.
 */
export type HandMerge = 'merged' | 'needs four' | 'not now' | 'not alike';
export function mergeByHand(town: Town, dragged: number, onto: number): HandMerge {
  const a = town.person(dragged), b = town.person(onto);
  if (!a || !b || a === b || !experiment('merge') || !ready(town, a) || !ready(town, b)) return 'not alike';
  if (!preparing(town)) return 'not now';
  if (mergeKey(town, a) !== mergeKey(town, b)) return 'not alike';
  const others = mergePartners(town, b).filter((p) => p !== a).slice(0, mergeRules.size - 2);
  if (others.length < mergeRules.size - 2) return 'needs four';
  keepMerge(town, mergeFour(town, [b, a, ...others], unitTypeOf(b)));
  return 'merged';
}
/**
 * The formation tool's Merge (the user, 2026-12-01: "Take out the feature of dragging units to move them."): every four
 * of a kind and tier, each four the nearest to one another, are called at once and merge as the automatic calls do, in
 * the player's time (`preparing`), wherever no foe is near. How many calls were given.
 */
export function mergeAll(town: Town): number {
  if (!experiment('merge') || !preparing(town)) return 0;
  const groups = new Map<string, Person[]>();
  for (const p of town.folk) {
    if (!isTreeBorn(p) || p.faction !== town.controlFaction || !callable(town, p, true)) continue;
    groups.set(mergeKey(town, p), [...(groups.get(mergeKey(town, p)) ?? []), p]);
  }
  let made = 0;
  for (const k of [...groups.keys()].sort()) {
    const left = [...groups.get(k)!].sort((a, b) => a.id - b.id);
    const n = mergeRules.size;
    while (left.length >= n) {
      const first = left.shift()!;
      left.sort((a, b) => distance(a.position, first.position) - distance(b.position, first.position) || a.id - b.id);
      const three = left.splice(0, n - 1),
        four = [first, ...three],
        middle = { x: four.reduce((s, q) => s + q.position.x, 0) / n, y: four.reduce((s, q) => s + q.position.y, 0) / n };
      four.sort((a, b) => distance(a.position, middle) - distance(b.position, middle) || a.id - b.id);
      if (call(town, four, true)) ++made;
    }
  }
  return made;
}
/** Who could merge with `p` by hand: its kind and tier, ready, the unplaced first, then the nearest. */
export function mergePartners(town: Town, p: Person): Person[] {
  const key = mergeKey(town, p);
  return town.folk
    .filter((q) => q !== p && ready(town, q) && mergeKey(town, q) === key)
    .sort((x, y) => Number(!!slotOf(town, x.id)) - Number(!!slotOf(town, y.id)) || distance(x.position, p.position) - distance(y.position, p.position) || x.id - y.id);
}
/**
 * "Rise up" (`units:rise`, `odin-perks.ts`). The user, 2026-12-02: "Level-up → strengthen 10% of the current units →
 * size up." A tenth of the living tree children, rounded up and at least one, grow one tier, drawn by `hash01` of the
 * seed and the choices made among those below the highest, fighters before workers; each plays the merge's rise with
 * nothing drawn in. Works with merging switched off, as a tier born does. How many grew.
 */
export const riseRules = { share: 0.1 };
export function riseUp(town: TownState, draw: number): number {
  const living = town.folk.filter((p) => isTreeBorn(p) && p.health > 0 && p.downedAt < 0 && p.faction === town.controlFaction);
  const want = Math.max(1, Math.ceil(living.length * riseRules.share)),
    seed = town.world.seed(),
    key = (p: Person) => (unitTypeOf(p) === 'worker' ? 1 : 0) + hash01(seed, draw, p.id, 0x5153);
  const chosen = living.filter((p) => sproutTier(p) < mergeRules.most).sort((a, b) => key(a) - key(b)).slice(0, want);
  for (const p of chosen) {
    p.level = sproutTier(p) + 1;
    p.health = 1;
    settleUnitStats(town, p);
    keepMerge(town, { at: town.time, keeper: p.id, tier: p.level, absorbed: [] });
  }
  return chosen.length;
}
