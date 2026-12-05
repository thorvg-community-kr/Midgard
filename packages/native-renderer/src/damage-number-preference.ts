// Whether damage numbers are drawn over the fight (Settings, "Damage numbers"; on unless turned off), kept in this
// browser. The fight still reads without them: hit flashes, recoils and bars.
const storageKey = 'midgard.damageNumbers';
let on: boolean | null = null;

export function damageNumbersOn(): boolean {
  if (on !== null) return on;
  on = true;
  try {
    on = globalThis.localStorage?.getItem(storageKey) !== 'off';
  } catch {
    // Unreadable storage keeps them on.
  }
  return on;
}
export function setDamageNumbers(value: boolean): void {
  on = value;
  try {
    globalThis.localStorage?.setItem(storageKey, value ? 'on' : 'off');
  } catch {
    // The choice still applies for this session.
  }
}
