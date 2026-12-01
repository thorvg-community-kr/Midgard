// The rows of Odin's automatic skills and the marks they leave on others, apart from what casts them
// (`odin-skills.ts`), so the level cards (`odin-perks.ts`) and a blow's swing (`swing.ts`) can read them without the
// fight's modules. An experiment behind the switch `odinSkills`. Nothing here is saved: a load forgets who is hasted
// or held.
import type { Monster, Person } from './person';

/** Each skill a card: its id, name, one line, and how many times it can be chosen (its levels). */
export const odinSkillRows: readonly (readonly [string, string, string, number])[] = [
  ['odinskill:spear', 'Gungnir thrown', 'Odin throws his spear through a line of enemies by himself. Each level it flies farther, strikes harder and runs through more.', 5],
  ['odinskill:roots', 'Grasping roots', 'When enemies crowd Odin, roots burst round him, hold them still a moment and hurt them.', 5],
  ['odinskill:call', 'War cry', 'Now and then Odin cries out, and the tree children near him strike faster for a while.', 5],
  ['odinskill:mend', 'Mending pulse', 'Now and then Odin heals the hurt tree children near him, and himself a little.', 5],
  // The user, 2026-12-02: chain lightning "chains to 2, 4, 8 enemies", and ravens "(1, 2, 3, 4 ravens)".
  ['odinskill:chain', 'Chain lightning', "Odin's spear calls lightning that leaps from the enemy he strikes to more enemies.", 3],
  // The user, 2026-12-02: "add the spear throw at the start of battle (a one-time) skill, and add its presentation".
  ['odinskill:first', 'The first spear', 'When the day begins, Odin hurls his spear high over the field into the thick of the first enemies. Each level it strikes wider and harder.', 3],
  // The user, 2026-12-02: "not by number; two from the start, and upgrades in the direction of how fast they fling
  // feathers, or more feathers flung".
  // The user, 2026-12-02: "Add the two wolves. Add the Valkyrie → when [a unit] dies, it is revived once."
  ['odinskill:wolves', 'Geri and Freki', "Odin's two wolves fight beside him and come back after a while when they fall. Each level they bite harder, last longer and come back sooner.", 5],
  ['odinskill:valkyrie', 'The Valkyrie', 'A Valkyrie catches a fallen tree child and sets it down alive again, once for each. Each level she catches more a day and sooner.', 3],
  ['odinskill:ravens', 'Ravens', 'Two ravens fight beside Odin, flinging their feathers at the enemies. Each level they throw faster or throw more feathers.', 5],
];
/** Tree children striking faster after a war cry, until when; and by how much their swing quickens. */
const hasted = new WeakMap<Person, number>();
export const hasteRules = { speed: 1.6 };
export const hasten = (p: Person, until: number): void => void hasted.set(p, Math.max(hasted.get(p) ?? -1, until));
/** The factor on `p`'s swing speed at `now`: quicker while a war cry lasts. */
export const hasteOf = (p: Person, now: number): number => ((hasted.get(p) ?? -1) > now ? hasteRules.speed : 1);
/** Enemies held by roots, until when. */
const held = new WeakMap<Monster, number>();
export const holdFast = (m: Monster, until: number): void => void held.set(m, Math.max(held.get(m) ?? -1, until));
export const heldFast = (m: Monster, now: number): boolean => (held.get(m) ?? -1) > now;
