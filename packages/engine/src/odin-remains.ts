// What a fallen enemy teaches Odin. The user, 2026-12-02: "The resources and corpses going straight [to Odin] seems
// better for optimisation too.", then "Make the pulling off by default / always absorbed into Odin even when far away
// (the units' corpses)." So a kill that teaches Odin pays him at once, wherever it fell and however far he stands: no
// remains lie waiting for him. With the experiment `flights` on, each draw is remembered a moment so that the picture
// (`thought-remains.ts`) can fly the kill's pieces into him; off, nothing is kept. Nothing is saved.
import type { Point } from './geometry';
import { experiment } from './experiments';
import { odinOf } from './odin-identity';
import type { TownState } from './town-state';

export const remainsRules = {
  /** Seconds a draw is kept for the picture to read. */
  kept: 2,
};
/** What a kill holds for Odin: its experience, and whether it gives him mana. */
export interface Remains {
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
  drawn: RemainsDrawn[];
  serial: number;
}
const states = new WeakMap<TownState, RemainsState>();
/** What was drawn in lately, oldest first, for the picture (only with `flights` on). */
export const remainsDrawn = (town: TownState): readonly RemainsDrawn[] => states.get(town)?.drawn ?? [];
/** A kill of `creature` at `at` that teaches Odin `remains` is drawn into him now: `pay` is paid at once. */
export function drawIn(town: TownState, creature: number, at: Point, remains: Remains, pay: (remains: Remains) => void): void {
  const odin = odinOf(town);
  if (!odin || odin.health <= 0) return;
  pay(remains);
  if (!experiment('flights')) return;
  let state = states.get(town);
  if (!state) states.set(town, (state = { drawn: [], serial: 0 }));
  if (state.drawn.length && town.time - state.drawn[0].at > remainsRules.kept)
    state.drawn = state.drawn.filter((d) => town.time - d.at <= remainsRules.kept);
  state.drawn.push({ serial: ++state.serial, creature, from: { ...at }, at: town.time });
}
