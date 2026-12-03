// Experiments the user can compare by hand in the live game: each a switch kept in this browser's settings
// (`experiment-settings.ts`), never in a save. With a switch off the game plays exactly as before.
export interface Experiments { [key: string]: boolean }
const defaults: Experiments = {
  // Merging is on again, called and played as a moment (the user, 2026-12-03: "change it back so that when enough
  // troops have gathered, they merge -- but it needs a presentation"; `sprout-merge.ts`).
  merge: true,
  // Random births are gone (the user, 2026-12-02: "don't limit it to 2 at random a round; let the user make
  // every kind, strategically"): every kind Odin has opened can be chosen.
  randomBirth: false,
  mashing: true,
  walls: false,
  bosses: true,
  odinSkills: true,
  kindUpgrades: true,
  steps: true,
  arena: true,
  // Giants rear and cry, heartening the horde about them (the user, 2026-12-03; `giant-cry.ts`).
  giantCry: true,
  // Resources and remains go to Odin at once from any distance; their flights to him are pictures only, kept behind
  // this switch (the user, 2026-12-02: "Make the pulling off by default / always absorbed into Odin even when far away").
  flights: false,
};
let current: Experiments = { ...defaults };
export const experiment = (key: string): boolean => current[key] ?? false;
export const currentExperiments = (): Experiments => ({ ...current });
export const experimentDefaults = (): Experiments => ({ ...defaults });
export function setExperiments(next: Experiments): void {
  // A stored switch of the rounds, which are the game now (`battle-state.ts`), is ignored.
  // A stored switch of random births is ignored too: every opened kind can be chosen.
  const { rounds: _rounds, randomBirth: _random, ...kept } = next;
  current = { ...defaults, ...kept };
  // The campaign in steps (`campaign-steps.ts`) is made of the days and their bosses.
  if (current.steps) current.bosses = true;
}
