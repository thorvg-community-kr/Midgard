import { odinDialDefaults, resetOdinDials, setOdinDials, type OdinDials } from '../../../../packages/engine/src/odin-dials';

// Odin's dials are the player's difficulty like the invasion's: a setting of this browser, never of a save.
const storageKey = 'midgard.odin';

function storedDials(): Partial<OdinDials> {
  try {
    const saved: unknown = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '{}');
    if (!saved || typeof saved !== 'object') return {};
    const kept: Partial<OdinDials> = {},
      value = saved as Record<string, unknown>;
    for (const key of ['giveLife', 'perKill', 'perSecond', 'most', 'levels'] as const)
      if (typeof value[key] === 'number' && Number.isFinite(value[key]) && value[key] >= 0) kept[key] = value[key];
    if (kept.levels !== undefined && kept.levels <= 0) delete kept.levels;
    return kept;
  } catch {
    return {};
  }
}
let changed = storedDials();
setOdinDials({ ...odinDialDefaults, ...changed });

export function changeOdin(change: Partial<OdinDials>): void {
  changed = { ...changed, ...change };
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(changed));
  } catch {
    // The settings still apply for this session when storage is unavailable.
  }
  setOdinDials({ ...odinDialDefaults, ...changed });
}
export function resetOdin(): void {
  changed = {};
  try {
    globalThis.localStorage?.removeItem(storageKey);
  } catch {
    // Nothing stored to clear.
  }
  resetOdinDials();
}
/** The values each of Odin's steppers walks through. */
export const odinSteps = {
  giveLife: [0, 5, 10, 15, 20, 25, 30, 40, 50],
  perKill: [0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20],
  perSecond: [0, 0.25, 0.5, 1, 2, 3, 4, 5, 10],
  most: [50, 75, 100, 150, 200, 300, 500],
  levels: [0.5, 0.75, 1, 1.5, 2, 3, 4],
} as const;
