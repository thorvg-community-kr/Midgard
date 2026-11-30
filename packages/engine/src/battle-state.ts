// Whether the day's battle is on, and Odin's experience banked through it, with the rounds' experiment
// (`raid-rounds.ts`). The user, 2026-12-01: "let the corpses stay for the round, and when the round ends they are
// absorbed into Odin all at once ... and the experience is gained then", "make Give life not consume mana either. When
// the battle ends there is that much available time. During the available time → giving life / building buildings are
// possible." Kept light (no imports of the game's systems) so that the rules that ask can import it. The bank is kept
// as one `lore:<points>` entry of `town.told`, so a save made mid-battle pays it on load.
import { experiment } from './experiments';
import type { TownState } from './town-state';

/** The small line beside Odin, or on a refused stake, while the battle is on. */
export const battleNote = 'Not during battle';
const battles = new WeakMap<TownState, boolean>();
export function setBattle(town: TownState, on: boolean): void {
  battles.set(town, on);
}
/** True while the day's battle is on with the rounds on: no Give life, no new site or road. */
export const inBattle = (town: TownState): boolean => experiment('rounds') && !!battles.get(town);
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
/** Banks `points` of Odin's experience while the battle is on; false when it is not, and they are gained now. */
export function bank(town: TownState, points: number): boolean {
  if (!inBattle(town) || points <= 0) return false;
  keep(town, banked(town) + points);
  return true;
}
/** Takes what is banked, to be paid now. */
export function takeBanked(town: TownState): number {
  const points = banked(town);
  keep(town, 0);
  return points;
}
