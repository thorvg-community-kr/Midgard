import {
  invasionDefaults,
  resetInvasionDials,
  setInvasionDials,
  type InvasionDials,
} from '../../../../packages/engine/src/raid-progression';

// The invasion's settings are the player's difficulty: a setting of this browser, never of a save.
const storageKey = 'midgard.invasion';

function storedDials(): Partial<InvasionDials> {
  try {
    const saved: unknown = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '{}');
    if (!saved || typeof saved !== 'object') return {};
    const kept: Partial<InvasionDials> = {},
      value = saved as Record<string, unknown>;
    for (const key of ['stream', 'brutes', 'ranged', 'elites', 'might'] as const) if (typeof value[key] === 'boolean') kept[key] = value[key];
    for (const key of ['gap', 'quiet', 'size', 'thicken', 'growth', 'pace', 'harden', 'hardenFrom', 'roundBreather', 'dayScale', 'roundGrowth', 'roundHarden', 'stepHarden'] as const)
      if (typeof value[key] === 'number' && Number.isFinite(value[key]) && value[key] >= 0) kept[key] = value[key];
    return kept;
  } catch {
    return {};
  }
}
function store(dials: Partial<InvasionDials>): void {
  try {
    if (Object.keys(dials).length) globalThis.localStorage?.setItem(storageKey, JSON.stringify(dials));
    else globalThis.localStorage?.removeItem(storageKey);
  } catch {
    // The settings still apply for this session when storage is unavailable.
  }
}

let changed = storedDials();
setInvasionDials({ ...invasionDefaults, ...changed });

export function changeInvasion(change: Partial<InvasionDials>): void {
  changed = { ...changed, ...change };
  store(changed);
  setInvasionDials({ ...invasionDefaults, ...changed });
}
export function resetInvasion(): void {
  changed = {};
  store(changed);
  resetInvasionDials();
}

/** The values each stepper walks through; `undefined` is the stream's own gap. */
export const invasionSteps = {
  gap: [undefined, 1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60],
  quiet: [0, 1, 2, 4, 6, 10, 15, 20, 30, 60],
  size: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4],
  growth: [0, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2],
  thicken: [0, 0.5, 1, 1.5, 2, 3, 4, 6],
  pace: [0, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2],
  harden: [0, 0.02, 0.03, 0.05, 0.08, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3],
  hardenFrom: [0, 3, 5, 8, 10, 15, 20, 30],
  roundBreather: [20, 30, 40, 60, 75, 90, 120, 150, 180, 240],
  dayScale: [0.5, 0.75, 1, 1.25, 1.5, 2],
  roundGrowth: [0, 0.02, 0.05, 0.1, 0.15, 0.2],
  stepHarden: [0, 0.1, 0.25, 0.5, 0.75, 1],
  roundHarden: [0, 0.03, 0.05, 0.06, 0.08, 0.1, 0.15, 0.2, 0.25, 0.3],
} as const;
/** The step `by` places from `value` in `steps` (ascending, `undefined` first); a value off the steps moves to its neighbour. */
export function stepped<T extends number | undefined>(steps: readonly T[], value: T, by: number): T {
  const rank = (step: T) => step ?? -Infinity,
    below = steps.filter((step) => rank(step) < rank(value)).length,
    at = steps.indexOf(value) >= 0 ? below : by > 0 ? below - 1 : below;
  return steps[Math.max(0, Math.min(steps.length - 1, at + by))];
}
