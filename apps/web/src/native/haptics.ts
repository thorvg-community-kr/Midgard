// Short pulses on a phone (the user, 2026-12-02: "+ mobile vibration. Ah, when the camera shakes there must be mobile
// vibration (bosses)."): a tiny tick for each press of Give life, a short double pulse as the children stand up, and a
// pulse as long as the view's shake is strong (a boss's heavy strike), at most one every `gap`. Only where the browser
// can (`navigator.vibrate`: Android; iOS ignores it), only on a touch screen, never with reduced motion, and never once
// the player has turned it off in Settings (kept in this browser).
const storageKey = 'midgard.vibration';
let on: boolean | null = null;

export const hapticRules = {
  press: 10,
  born: [18, 40, 18] as number[],
  /** A shake's pulse: from `least` at the lightest to `most` at trauma 1. */
  least: 20,
  most: 60,
  /** No pulse sooner than this (ms) after the last one. */
  gap: 150,
  /** Trauma that has risen at least this much since the last frame is a new strike. */
  rise: 0.15,
};
/** Whether the player has vibration on (on unless turned off). */
export function vibrationOn(): boolean {
  if (on !== null) return on;
  on = true;
  try {
    on = globalThis.localStorage?.getItem(storageKey) !== 'off';
  } catch {
    // Unreadable storage keeps it on.
  }
  return on;
}
export function setVibration(value: boolean): void {
  on = value;
  try {
    globalThis.localStorage?.setItem(storageKey, value ? 'on' : 'off');
  } catch {
    // The choice still applies for this session.
  }
}
const query = (q: string): boolean => {
  try {
    return !!globalThis.matchMedia?.(q).matches;
  } catch {
    return false;
  }
};
let last = -Infinity;
/** One pulse (or a pattern), if this device and the player allow it. */
export function buzz(pattern: number | number[], force = false): void {
  const nav = globalThis.navigator as (Navigator & { vibrate?: (p: number | number[]) => boolean }) | undefined;
  if (!nav?.vibrate || !vibrationOn() || !query('(pointer: coarse)') || query('(prefers-reduced-motion: reduce)')) return;
  const now = globalThis.performance?.now() ?? Date.now();
  if (now - last < hapticRules.gap && !force) return;
  last = now;
  try {
    nav.vibrate(pattern);
  } catch {
    // A browser that refuses is left alone.
  }
}
const lastTrauma = new WeakMap<object, number>();
/** Once a frame: a pulse when the view's shake rises (`viewTrauma` in `combat-effects.ts`), as long as it is strong. */
export function shakeBuzz(owner: object, trauma: number): void {
  const before = lastTrauma.get(owner) ?? 0;
  lastTrauma.set(owner, trauma);
  if (trauma - before >= hapticRules.rise) buzz(Math.round(hapticRules.least + (hapticRules.most - hapticRules.least) * Math.min(1, trauma)));
}
