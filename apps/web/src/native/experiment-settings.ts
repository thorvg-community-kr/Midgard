import { experimentDefaults, setExperiments, type Experiments } from '../../../../packages/engine/src/experiments';

// The experiments' switches: a setting of this browser, never of a save, applied at start and at once on a change.
const storageKey = 'midgard.experiments';
// Merging came back on by default on 2026-12-03 (`experiments.ts`): a switch stored before then is not read, and a new
// one is stored under its own name.
const mergeKey = 'merge.called';

/** A row of choices in place of On and Off: the Map row chooses Map 1, 2, 3 or 4 (kept as the `sideMap`, `longMap` and `stageMap` switches). */
export const experimentWords: Readonly<Record<string, readonly string[]>> = { sideMap: ['Map 1', 'Map 2', 'Map 3', 'Map 4'] };
/** Which of a choice row's words is chosen now. */
export const experimentChoice = (key: string): number =>
  key === 'sideMap' ? (experimentOn('stageMap') ? 3 : experimentOn('longMap') ? 2 : experimentOn('sideMap') ? 1 : 0) : experimentOn(key) ? 0 : 1;
/** Chooses one of a choice row's words. */
export function chooseExperiment(key: string, index: number): void {
  if (key !== 'sideMap') return changeExperiment(key, index === 0);
  changeExperiment('stageMap', index === 3);
  changeExperiment('longMap', index === 2);
  changeExperiment('sideMap', index === 1);
}
/** The experiments the Settings window lists, each with its plain name. */
export const experimentNames: readonly (readonly [string, string])[] = [
  ['merge', 'Merge fours'],
  ['mashing', 'Mash to work'],
  ['walls', 'Walls'],
  ['bosses', 'Bosses'],
  ['odinSkills', "Odin's skills"],
  ['kindUpgrades', 'Merged gear and skills'],
  ['steps', 'Nine-day campaign'],
  ['arena', "Ymir's brow"],
  ['sideMap', 'Map'],
  ['giantCry', "Giants' war cry"],
  ['flights', 'Flights to Odin'],
];
function stored(): Experiments {
  try {
    const saved: unknown = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '{}');
    if (!saved || typeof saved !== 'object') return {};
    const kept: Experiments = {};
    for (const [key, value] of Object.entries(saved as Record<string, unknown>)) {
      if (typeof value !== 'boolean' || key === 'merge') continue;
      kept[key === mergeKey ? 'merge' : key] = value;
    }
    return kept;
  } catch {
    return {};
  }
}
let changed = stored();
// `?map=1` to `4` chooses the map for this session's new games, for captures; it is not stored.
const mapQuery = (() => { try { return new URLSearchParams(globalThis.location?.search ?? '').get('map'); } catch { return null; } })();
if (mapQuery === '1' || mapQuery === '2' || mapQuery === '3' || mapQuery === '4')
  changed = { ...changed, sideMap: mapQuery === '2', longMap: mapQuery === '3', stageMap: mapQuery === '4' };
setExperiments(changed);

export const experimentOn = (key: string): boolean => changed[key] ?? experimentDefaults()[key] ?? false;
export function changeExperiment(key: string, on: boolean): void {
  changed = { ...changed, [key]: on };
  try {
    const { merge, ...rest } = changed;
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(merge === undefined ? rest : { ...rest, [mergeKey]: merge }));
  } catch {
    // The switch still applies for this session when storage is unavailable.
  }
  setExperiments(changed);
}
