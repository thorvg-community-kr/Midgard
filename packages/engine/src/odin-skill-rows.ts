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
