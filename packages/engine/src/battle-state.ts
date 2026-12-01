// Where the day stands with the rounds' experiment (`raid-rounds.ts`), and what may be done in it. The user, 2026-12-01:
// "make Give life not consume mana either", then "It would be better to have units created by day. And by day time stops
// for a while: ... it is unit placement time": giving life, staking and merging by hand are dawn acts. Kept light (no
// imports of the game's systems) so that the rules that ask can import it. An older save of the rounds may still hold
// experience banked through a day (one `lore:<points>` entry of `town.told`, from when the day's experience was paid at
// its end): it is paid on load (`takeBanked`) and the entry dropped; nothing is banked any more.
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
/**
 * The days of battle are the game (the user, 2026-12-02: "Make the rounds way fixed, as the default."): every town the
 * player is in plays by them once they have begun; the Combat Simulator's field and the title's showcase keep their own
 * rules.
 */
export const roundsOn = (town: TownState): boolean => !town.combatField && !town.titleShowcase && phases.has(town);
/**
 * The phase, once the days have begun in this town (`stepRounds`, from the first tick of a game with its stream); a
 * town the days have not looked at (the stream switched off, a stand-in of a test or a tool) keeps the calendar's rules.
 */
export const dayPhase = (town: TownState): DayPhase | undefined => (roundsOn(town) ? phases.get(town) : undefined);
/** True while the day's battle is on with the rounds on: its battle and its dusk. */
export const inBattle = (town: TownState): boolean => { const p = dayPhase(town); return p === 'round' || p === 'dusk'; };
/** True in the dawn with the rounds on: the one time to give life, stake, and merge by hand. */
export const atDawn = (town: TownState): boolean => dayPhase(town) === 'dawn';
/**
 * Whether one of the player's acts (Give life, a stake, a merge by hand, the formation) may be done now: always. The
 * user first kept them to the placement and the night, then wrote on 2026-12-02, "Let the user keep using buildings and
 * other options during battle too, and let the formation be set up during battle too." Kept as the one place to ask.
 */
export const preparing = (_town: TownState): boolean => true;
/** Why an act of preparation may not be done now: only the battle forbids it. */
export const notNowNote = (_town: TownState): string => battleNote;
const roundTag = /^round:(\d+)$/;
let lastRoundTag: string | undefined, lastRound = 0;
/** The day reached, as the save keeps it (one `round:<n>` entry of `town.told`). */
export function roundReached(town: TownState): number {
  for (const entry of town.told) {
    if (!entry.startsWith('round:')) continue;
    // The whole horde reads this tag. Cache only its parsed number so edits, removals and old saves are read in order.
    if (entry === lastRoundTag) return lastRound;
    const m = roundTag.exec(entry);
    if (m) {
      lastRoundTag = entry;
      lastRound = Number(m[1]);
      return lastRound;
    }
  }
  return 0;
}
/** The levels bosses have given Odin on the day reached (`dayLevelCap` in `raid-rounds.ts`); kept in memory only. */
const bossLevels = new WeakMap<TownState, { day: number; paid: number }>();
export function bossLevelsPaid(town: TownState): number {
  const kept = bossLevels.get(town);
  return kept && kept.day === roundReached(town) ? kept.paid : 0;
}
export function payBossLevel(town: TownState): void {
  bossLevels.set(town, { day: roundReached(town), paid: bossLevelsPaid(town) + 1 });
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
