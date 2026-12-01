// How loud the music and the effects are, the player's two volumes in Settings (the user, 2026-12-02, of the phone's
// settings: "The mobile settings window is far too cluttered right now."; the volumes are among its essentials). Kept in
// this browser; each scales what is sent to the mixer from then on (`BrowserAudio.play`).
const keys = { music: 'midgard.volume.music', effects: 'midgard.volume.effects' } as const;
export type VolumePart = keyof typeof keys;
/** The steps a volume takes in Settings. */
export const volumeSteps = [0, 0.25, 0.5, 0.75, 1] as const;
const levels: Partial<Record<VolumePart, number>> = {};
const storage = (): Storage | undefined => (typeof document === 'undefined' ? undefined : globalThis.localStorage);
/** 0 to 1; 1 unless the player has turned it down. */
export function volume(part: VolumePart): number {
  let level = levels[part];
  if (level === undefined) {
    level = 1;
    try {
      const saved = Number(storage()?.getItem(keys[part]) ?? '1');
      if (Number.isFinite(saved)) level = Math.min(1, Math.max(0, saved));
    } catch {
      // Storage may be closed to the page; the default stands.
    }
    levels[part] = level;
  }
  return level;
}
export function setVolume(part: VolumePart, value: number): void {
  levels[part] = Math.min(1, Math.max(0, value));
  try {
    storage()?.setItem(keys[part], String(levels[part]));
  } catch {
    // The choice still applies for this session.
  }
}
