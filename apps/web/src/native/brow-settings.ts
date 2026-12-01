import { browDefaults, browDials } from '../../../../packages/engine/src/brow-shape';

// Ymir's brow's own setting (the `arena` experiment): the share of the stream's groups that come by the notch. A
// setting of this browser, never of a save, applied at start and at once on a change.
const storageKey = 'midgard.brow';
try {
  const saved: unknown = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? '{}');
  const notch = saved && typeof saved === 'object' ? (saved as { notch?: unknown }).notch : undefined;
  if (typeof notch === 'number' && notch >= 0 && notch <= 1) browDials.notch = notch;
} catch {
  // Storage unavailable: the default holds.
}
/** The choices the Settings row steps through. */
export const notchSteps = [0, 0.05, 0.1, 0.2, 0.35] as const;
export function changeNotch(share: number): void {
  browDials.notch = share;
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify({ notch: share }));
  } catch {
    // The setting still applies for this session when storage is unavailable.
  }
}
export function resetBrowSettings(): void {
  changeNotch(browDefaults.notch);
}
