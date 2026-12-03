// The rows of Odin's automatic skills and the mark a held enemy carries, apart from what acts on them
// (`odin-skills.ts`), so the level cards (`odin-perks.ts`) and the monsters' step can read them without the fight's
// modules. An experiment behind the switch `odinSkills`. Nothing here is saved: a load forgets who is held.
import type { Monster } from './person';

/** Each skill a card: its id, name, one line, and how many times it can be chosen (its levels). The user, 2026-12-02:
 * "Just runes / ravens / wolves, that is enough.", then "Having chain lightning seems good." */
export const odinSkillRows: readonly (readonly [string, string, string, number])[] = [
  // The user, 2026-12-02: chain lightning "chains to 2, 4, 8 enemies"; then, of the cut, "Having chain lightning seems good."
  ['odinskill:chain', 'Chain lightning', "Odin's spear calls lightning that leaps from the enemy he strikes to more enemies.", 3],
  ['odinskill:wolves', 'Geri and Freki', "Odin's two wolves fight beside him and come back after a while when they fall. Each level they bite harder, last longer and come back sooner.", 5],
  ['odinskill:ravens', 'Ravens', 'Two ravens fight beside Odin, flinging their feathers at the enemies. Each level they throw faster or throw more feathers.', 5],
];
/** Enemies held still (a merged maul warrior's rising blow and the like, `kind-skills.ts`), until when. */
const held = new WeakMap<Monster, number>();
export const holdFast = (m: Monster, until: number): void => void held.set(m, Math.max(held.get(m) ?? -1, until));
export const heldFast = (m: Monster, now: number): boolean => (held.get(m) ?? -1) > now;
