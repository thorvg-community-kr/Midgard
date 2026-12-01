// Experiments the user can compare by hand in the live game: each a switch kept in this browser's settings
// (`experiment-settings.ts`), never in a save. With a switch off the game plays exactly as before.
export interface Experiments { [key: string]: boolean }
const defaults: Experiments = {
  merge: true,
  randomBirth: true,
  mashing: true,
  walls: false,
  bosses: true,
  odinSkills: true,
  kindUpgrades: true,
  steps: true,
  arena: true,
};
let current: Experiments = { ...defaults };
export const experiment = (key: string): boolean => current[key] ?? false;
export const experimentDefaults = (): Experiments => ({ ...defaults });
export function setExperiments(next: Experiments): void {
  // A stored switch of the rounds, which are the game now (`battle-state.ts`), is ignored.
  const { rounds: _rounds, ...kept } = next;
  current = { ...defaults, ...kept };
  // The campaign in steps (`campaign-steps.ts`) is made of the days and their bosses.
  if (current.steps) current.bosses = true;
}
