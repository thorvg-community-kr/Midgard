// Where the day stands with the rounds' experiment (`raid-rounds.ts`), and what may be done in it. The user, 2026-12-01:
// "make Give life not consume mana either", then "It would be better to have units created by day. And by day time stops
// for a while: ... it is unit placement time": giving life, staking and merging by hand are dawn acts. Kept light (no
// imports of the game's systems) so that the rules that ask can import it. An older save of the rounds may still hold
// experience banked through a day (one `lore:<points>` entry of `town.told`, from when the day's experience was paid at
// its end): it is paid on load (`takeBanked`) and the entry dropped; nothing is banked any more.
import { experiment } from './experiments';
import type { TownState } from './town-state';

/** The small line beside Odin, or on a refused stake, in the day's battle. */
export const battleNote = 'Not during battle';
/** Where the day stands (`raid-rounds.ts`): the dawn (the player's preparation, the world's clock standing), the day's
 * battle, its dusk (the flow stopped, the last fought out) and the night. */
export type DayPhase = 'dawn' | 'round' | 'dusk' | 'night' | 'rest';
const phases = new WeakMap<TownState, DayPhase>();
export function setPhase(town: TownState, phase: DayPhase): void {
  phases.set(town, phase);
}
/** The phase with the rounds on; a town the rounds have not yet looked at stands at its first dawn. */
export const dayPhase = (town: TownState): DayPhase | undefined => (experiment('rounds') ? phases.get(town) ?? 'dawn' : undefined);
/** True while the day's battle is on with the rounds on: its battle and its dusk. */
export const inBattle = (town: TownState): boolean => { const p = dayPhase(town); return p === 'round' || p === 'dusk'; };
/** True in the dawn with the rounds on: the one time to give life, stake, and merge by hand. */
export const atDawn = (town: TownState): boolean => dayPhase(town) === 'dawn';
/**
 * Whether one of the player's acts of preparation (Give life, a stake, a merge by hand) may be done now: always with the
 * rounds off; else in the player's time (the user, 2026-12-01: "Let buildings also be built only in the placement time:
 * in the placement time, or at night."): the placement (the first night's and each dawn's), the night and a rest day;
 * never in the battle, from "Begin the day" until the field is clear.
 */
export const preparing = (town: TownState): boolean => !experiment('rounds') || !inBattle(town);
/** Why an act of preparation may not be done now: only the battle forbids it. */
export const notNowNote = (_town: TownState): string => battleNote;
const roundTag = /^round:(\d+)$/;
/** The day reached, as the save keeps it (one `round:<n>` entry of `town.told`). */
export function roundReached(town: TownState): number {
  for (const entry of town.told) {
    const m = roundTag.exec(entry);
    if (m) return Number(m[1]);
  }
  return 0;
}
const loreTag = /^lore:(\d+)$/;
/** Experience banked for Odin, not yet paid. */
export function banked(town: TownState): number {
  for (const entry of town.told) {
    const m = loreTag.exec(entry);
    if (m) return Number(m[1]);
  }
  return 0;
}
function keep(town: TownState, points: number): void {
  const at = town.told.findIndex((entry) => loreTag.test(entry));
  if (points <= 0) {
    if (at >= 0) town.told.splice(at, 1);
  } else if (at >= 0) town.told[at] = `lore:${points}`;
  else town.told.push(`lore:${points}`);
}
/** Takes what is banked, to be paid now. */
export function takeBanked(town: TownState): number {
  const points = banked(town);
  keep(town, 0);
  return points;
}
