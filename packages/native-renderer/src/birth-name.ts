// The name a tree child is born as, floated over it as it stands up from its tree: its kind, told by the variety it
// was born as by lot (`kind-varieties.ts`: a warrior by its weapon, a mage's or an archer's own), else its kind's name.
import { varietyBySeed, varietyNames, warriorVarietyNames, warriorVarietyOf, workerVarietyNames, workerVarietyOf } from '../../engine/src/kind-varieties';
import type { Person } from '../../engine/src/person';
import { unitType, unitTypeOf } from '../../engine/src/unit-types';

const titled = (words: string): string => words.replace(/(^|\s)\w/g, (c) => c.toUpperCase());

/** The English name a tree child is born as ("Sword Warrior", "Fire Mage", "Worker"). */
export function birthName(seed: number, p: Person): string {
  const warrior = warriorVarietyOf(p);
  if (warrior) return warriorVarietyNames[warrior];
  const worker = workerVarietyOf(p);
  if (worker) return workerVarietyNames[worker];
  const variety = varietyBySeed(seed, p);
  return titled(variety ? varietyNames[variety] : unitType(unitTypeOf(p)).name);
}
