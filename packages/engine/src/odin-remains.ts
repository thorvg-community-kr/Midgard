// What a fallen enemy leaves, and what it teaches Odin. The user, 2026-12-01: "And right now it looks as if experience
// comes in at once when a unit is killed, rather than accumulating only when the corpses are absorbed." So a kill that
// would teach Odin leaves remains where it fell, holding its experience (and, where kills give mana, its mana), and they
// are paid to him only when they are drawn into him: once they have lain their time and he stands within reach, one
// after another in a stream. The picture (`thought-remains.ts`) pulls exactly the remains drawn here, when they are.
// Remains never sink unpaid: far from him they lie until he comes, at most `most` seconds, and are then drawn in from
// where they lie; a day held draws in all that lie on the field, and so does the run's win. Nothing is saved: a save
// counts what still lies into Odin's experience (`pendingRemains`, `save-game.ts`).
import { distance, type Point } from './geometry';
import { odinOf } from './odin-identity';
import type { TownState } from './town-state';

export const remainsRules = {
  /** Seconds remains lie before Odin draws them in; sooner, `nearLie`, while he stands within `near` tiles. */
  lie: 2.5,
  near: 2.5,
  nearLie: 0.8,
  /** Tiles from Odin within which remains are drawn in. */
  reach: 7,
  /** Seconds remains lie at most before they are drawn in from wherever they lie. */
  most: 20,
  /** Remains lying at once: past it the oldest is drawn in at once. */
  cap: 40,
  /** Seconds between one remains drawn in and the next. */
  stream: 0.12,
  /** Seconds a draw is kept for the picture to read. */
  kept: 2,
};
export interface Remains {
  /** The monster that fell. */
  creature: number;
  at: Point;
  /** Clock time it fell. */
  fell: number;
  /** Experience it holds for Odin, and whether it gives him mana. */
  points: number;
  mana: boolean;
}
export interface RemainsDrawn {
  /** Counts up with every draw, so that the picture takes each once. */
  serial: number;
  creature: number;
  from: Point;
  /** Clock time it was drawn in and paid. */
  at: number;
}
interface RemainsState {
  lying: Remains[];
  drawn: RemainsDrawn[];
  next: number;
  serial: number;
  /** Everything lying is drawn in, near or far, until none is left: a day held, the run won. */
  sweep: boolean;
}
const states = new WeakMap<TownState, RemainsState>();
function stateOf(town: TownState): RemainsState {
  let state = states.get(town);
  if (!state) states.set(town, (state = { lying: [], drawn: [], next: 0, serial: 0, sweep: false }));
  return state;
}
/** What lies now, oldest first. */
export const remainsLying = (town: TownState): readonly Remains[] => states.get(town)?.lying ?? [];
/** What was drawn in lately, oldest first, for the picture. */
export const remainsDrawn = (town: TownState): readonly RemainsDrawn[] => states.get(town)?.drawn ?? [];
/** Experience and mana still lying on the field. */
export function pendingRemains(town: TownState): { points: number; mana: number } {
  let points = 0, mana = 0;
  for (const r of remainsLying(town)) {
    points += r.points;
    if (r.mana) ++mana;
  }
  return { points, mana };
}
/** A kill that teaches Odin: its remains lie where it fell. The record of `creature`, made if it is new. */
export function remainsOf(town: TownState, creature: number, at: Point): Remains {
  const state = stateOf(town),
    found = state.lying.find((r) => r.creature === creature);
  if (found) return found;
  const remains = { creature, at: { ...at }, fell: town.time, points: 0, mana: false };
  state.lying.push(remains);
  return remains;
}
/** Everything lying is drawn in, one after another, wherever it lies. */
export function sweepRemains(town: TownState): void {
  const state = states.get(town);
  if (state?.lying.length) state.sweep = true;
}
/**
 * Once a tick: remains whose time has come (`all`: every one lying, at once, for a load's settling and the tests), within Odin's reach, are drawn into him in a stream, and only then is what
 * they hold paid (`pay`: experience, and mana where kills give it).
 */
export function drawRemains(town: TownState, pay: (remains: Remains) => void, all = false): void {
  const state = states.get(town);
  if (!state) return;
  if (state.drawn.length && town.time - state.drawn[0].at > remainsRules.kept)
    state.drawn = state.drawn.filter((d) => town.time - d.at <= remainsRules.kept);
  if (!state.lying.length) {
    state.sweep = false;
    return;
  }
  const odin = odinOf(town);
  if (!odin || odin.health <= 0 || odin.downedAt >= 0) return;
  const take = (r: Remains) => {
    state.drawn.push({ serial: ++state.serial, creature: r.creature, from: r.at, at: town.time });
    pay(r);
  };
  while (state.lying.length > (all ? 0 : remainsRules.cap)) take(state.lying.shift()!);
  if (town.time < state.next) return;
  const index = state.lying.findIndex((r) => {
    const age = town.time - r.fell, gap = distance(odin.position, r.at);
    return state.sweep || age >= remainsRules.most || (gap <= remainsRules.reach && (age >= remainsRules.lie || (gap <= remainsRules.near && age >= remainsRules.nearLie)));
  });
  if (index < 0) return;
  take(state.lying.splice(index, 1)[0]);
  state.next = town.time + remainsRules.stream;
}
