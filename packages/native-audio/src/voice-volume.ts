// How loud voices are: people's tone lines and the saga's hummed lines share this one setting.
const key = 'midgard.voices.volume';
let level: number | undefined;
// Only a page has storage worth asking; elsewhere the setting lives for the session.
const storage = (): Storage | undefined => (typeof document === 'undefined' ? undefined : globalThis.localStorage);
/** 0 to 1; 1 unless the player has turned voices down. */
export function voiceVolume(): number {
  if (level === undefined) {
    level = 1;
    try {
      const saved = Number(storage()?.getItem(key) ?? '1');
      if (Number.isFinite(saved)) level = Math.min(1, Math.max(0, saved));
    } catch {
      // Storage may be closed to the page; the default stands.
    }
  }
  return level;
}
export function setVoiceVolume(value: number): void {
  level = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
  try {
    storage()?.setItem(key, String(level));
  } catch {
    // Kept for this session only.
  }
}
