export const unitAnimationFps = 24;

/** Rate of the small units' pose drawings at this zoom. Placement follows the presented position every frame. */
export function smallUnitFps(zoom: number): number {
  if (zoom >= 4) return unitAnimationFps;
  if (zoom >= 3) return 18;
  return zoom >= 2 ? 12 : 8;
}

/** One drawing per slot of unpaused presentation time. Spread the work of a crowd across refreshes. */
export function unitAnimationFrame(seconds: number, id = 0, fps = unitAnimationFps): number {
  return Math.floor(seconds * fps + ((id * 7) & 15) / 16 + 1e-8);
}

/** Show the impact on the first drawing that spans it, even when it fell between two refreshes. */
export function contactSample(now: number, previous: number | undefined, contact: number): number {
  return previous !== undefined && previous < contact && now >= contact ? contact : now;
}
