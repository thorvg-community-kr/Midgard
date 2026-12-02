// Odin's own upgrades as runes. The user, 2026-12-02: "make all the upgrades of Odin's own stats into individual runes:
// the rune of healing, the rune of mana, the rune of attack speed, the rune of movement speed: like this, make Odin's
// own abilities individual runes." Each rune is one level card (`rune:<id>`, a `perk:` entry like every choice) with its
// own sign of the Elder Futhark, and the plain `odin:` and `mana:` rows it replaces are its members: an older save's
// `perk:odin:*` and `perk:mana:*` entries count as levels of the rune they now belong to, so nothing new is saved and
// nothing earned is lost.
import type { TownState } from './town-state';

export interface Rune {
  id: string;
  /** Its name and one line on its card, in plain words. */
  name: string;
  line: string;
  /** The Elder Futhark letter cut on its stone. */
  sign: 'uruz' | 'ansuz' | 'tiwaz' | 'sowilo' | 'raidho' | 'fehu';
  /** The rows of before that are now this rune's levels. */
  members: readonly string[];
  /** How many levels it can have; Infinity for a rune that can be raised without end. */
  most: number;
}
export const runes: readonly Rune[] = [
  { id: 'rune:healing', name: 'Rune of Health', line: 'Odin can take more blows.', sign: 'uruz', members: ['odin:health'], most: Infinity },
  { id: 'rune:mana', name: 'Rune of Mana', line: 'Odin holds more mana, and more comes back to him.', sign: 'ansuz',
    members: ['mana:most', 'mana:kill', 'mana:flow'], most: Infinity },
  { id: 'rune:might', name: 'Rune of Might', line: "Odin's spear strikes harder and reaches a little farther.", sign: 'tiwaz',
    members: ['odin:blow', 'odin:spear'], most: Infinity },
  { id: 'rune:quick', name: 'Rune of Attack Speed', line: "Odin's blows come quicker.", sign: 'sowilo', members: [], most: 5 },
  { id: 'rune:swift', name: 'Rune of Movement Speed', line: 'Odin walks faster.', sign: 'raidho', members: ['odin:pace'], most: 3 },
  { id: 'rune:gather', name: 'Rune of Gathering', line: 'Odin works faster, finds work farther off and draws in resources from farther away.',
    sign: 'fehu', members: ['odin:work', 'odin:reach', 'odin:pull'], most: 6 },
];
export const runeRules = {
  /** Attack speed: his swings quicken by this share a level. */
  quick: 0.15,
  /** The levels that still add to what was capped as its own row before: Welling mana, Gungnir's reach, Odin's hands,
   * Odin's eye and Odin's pull. */
  flowMost: 3,
  spearMost: 2,
  workMost: 2,
  reachMost: 2,
  pullMost: 6,
};
/** A rune's level: its own cards and every card of the rows it took over (a rare card counts twice), read from
 * `town.told` as `perkCount` of `odin-perks.ts` reads a row (not imported: that module builds its rows from this table). */
export function runeLevel(town: TownState, id: string): number {
  const rune = runes.find((r) => r.id === id);
  if (!rune) return 0;
  const ids = new Set([rune.id, ...rune.members]);
  let level = 0;
  for (const told of town.told) {
    const colon = told.indexOf(':');
    if (colon > 0 && ['perk', 'perk-twice'].includes(told.slice(0, colon)) && ids.has(told.slice(colon + 1))) ++level;
  }
  return level;
}
/** Odin's runes taken, in the order of the table: for their stones in the world. */
export const runesTaken = (town: TownState): Rune[] => runes.filter((rune) => runeLevel(town, rune.id) > 0);
