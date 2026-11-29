// Debug mode is a setting of this browser, never of a save: it shows what only developers need, such as the
// invasion's readout.
const storageKey = 'midgard.debug';

function stored(): boolean {
  try {
    return globalThis.localStorage?.getItem(storageKey) === 'on';
  } catch {
    return false;
  }
}
let on = stored();
export const debugMode = (): boolean => on;
export function setDebugMode(value: boolean): void {
  on = value;
  try {
    if (on) globalThis.localStorage?.setItem(storageKey, 'on');
    else globalThis.localStorage?.removeItem(storageKey);
  } catch {
    // The setting still applies for this session when storage is unavailable.
  }
}
