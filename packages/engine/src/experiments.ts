// Experiments the user can compare by hand in the live game: each a switch kept in this browser's settings
// (`experiment-settings.ts`), never in a save. With a switch off the game plays exactly as before.
export interface Experiments { [key: string]: boolean }
const defaults: Experiments = {
  // Merging is on again, called and played as a moment (the user, 2026-12-03: "change it back so that when enough
  // troops have gathered, they merge -- but it needs a presentation"; `sprout-merge.ts`).
  merge: true,
  mashing: true,
  walls: false,
  bosses: true,
  odinSkills: true,
  kindUpgrades: true,
  steps: true,
  arena: true,
  // Map 2 (the user, 2026-12-05: "let me choose Map 1 / Map 2 in the settings, and have the enemies come out from the
  // left or the right"): Ymir's brow with its one way in through the left range, level with the start (`brow-shape.ts`).
  sideMap: false,
  // Map 3, the long shore (the user, 2026-12-05: "like Dungeon & Fighter, play flows left–right, but you can move up and
  // down"): a band across the screen with its way in at the left end (`long-shore-shaping.ts`); over Map 2 when both are on.
  longMap: false,
  // Map 4, the stage (the user, 2026-12-05, of Map 3: "Map 3 and Map 2 have practically no difference?", then "Leave Map
  // 3 as it is for now, and do it anew as Map 4"): the long shore narrowed to a framed lane (`browRules.stage`); over Map 3.
  stageMap: false,
  // Giants rear and cry, heartening the horde about them (the user, 2026-12-03; `giant-cry.ts`).
  giantCry: true,
  // Resources and remains go to Odin at once from any distance; their flights to him are pictures only, kept behind
  // this switch (the user, 2026-12-02: "Make the pulling off by default / always absorbed into Odin even when far away").
  flights: false,
};
let current: Experiments = { ...defaults };
export const experiment = (key: string): boolean => current[key] ?? false;
/** The map a new game lays now: 1 (Ymir's brow), 2 (the pass on the left), 3 (the long shore) or 4 (the stage). */
export const mapChoice = (): 1 | 2 | 3 | 4 => (current.stageMap ? 4 : current.longMap ? 3 : current.sideMap ? 2 : 1);
export const currentExperiments = (): Experiments => ({ ...current });
export const experimentDefaults = (): Experiments => ({ ...defaults });
export function setExperiments(next: Experiments): void {
  // A stored switch of the rounds, which are the game now (`battle-state.ts`), is ignored.
  // A stored switch of random births is ignored too: births are workers or fighters (`fighter-births.ts`).
  const { rounds: _rounds, randomBirth: _random, ...kept } = next;
  current = { ...defaults, ...kept };
  // The campaign in steps (`campaign-steps.ts`) is made of the days and their bosses.
  if (current.steps) current.bosses = true;
}
