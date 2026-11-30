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
  rounds: false,
  kindUpgrades: true,
};
let current: Experiments = { ...defaults };
export const experiment = (key: string): boolean => current[key] ?? false;
export const experimentDefaults = (): Experiments => ({ ...defaults });
export function setExperiments(next: Experiments): void { current = { ...defaults, ...next }; }
