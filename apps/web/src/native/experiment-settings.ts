import { experimentDefaults, setExperiments, type Experiments } from '../../../../packages/engine/src/experiments';

// The experiments' switches: a setting of this browser, never of a save, applied at start and at once on a change.
const storageKey = 'midgard.experiments';

/** The experiments the Settings window lists, each with its plain name. */
export const experimentNames: readonly (readonly [string, string])[] = [
  ['merge', 'Merge fours'],
  ['randomBirth', 'Random births'],
  ['mashing', 'Mash to work'],
  ['walls', 'Walls'],
  ['bosses', 'Bosses'],
  ['odinSkills', "Odin's skills"],
  ['rounds', 'Battle by day, rest by night'],
  ['kindUpgrades', 'Merged gear and skills'],
  ['steps', 'Fifteen days in three steps'],
  ['arena', "Ymir's brow"],
];
function stored(): Experiments {
  try {
    const saved: unknown = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '{}');
    if (!saved || typeof saved !== 'object') return {};
    const kept: Experiments = {};
    for (const [key, value] of Object.entries(saved as Record<string, unknown>)) if (typeof value === 'boolean') kept[key] = value;
    return kept;
  } catch {
    return {};
  }
}
let changed = stored();
setExperiments(changed);

export const experimentOn = (key: string): boolean => changed[key] ?? experimentDefaults()[key] ?? false;
export function changeExperiment(key: string, on: boolean): void {
  changed = { ...changed, [key]: on };
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(changed));
  } catch {
    // The switch still applies for this session when storage is unavailable.
  }
  setExperiments(changed);
}
