// The time particles run on: the presented world clock, so they pause and change speed with the game. Two hooks
// for the feel of a blow wait here, both off until the effect study says how they should be used: a hit-stop that
// holds every particle still for a moment, and a screen shake (`worldShake` in `combat-effects.ts` is the one
// shake that runs now, for slams, a guardian's fall, a den and the brood).
export const feelRules = {
  /** Seconds the particles hold still when a blow asks for a hit-stop; 0 is off. */
  hitStop: 0,
  /** Whether particle bursts may shake the view. */
  shake: false,
};
export class ParticleClock {
  /** Clock times at which a hold began, and the seconds held before each. */
  private holds: { at: number; seconds: number }[] = [];
  private past = 0;
  /** Asks for a hit-stop at clock time `at`; nothing happens while `feelRules.hitStop` is 0. */
  hold(at: number, seconds = feelRules.hitStop): void {
    if (seconds > 0) this.holds.push({ at, seconds });
  }
  /** The particles' time at world clock time `now`: the world's own, less what has been held. */
  time(now: number): number {
    let held = this.past;
    for (const h of this.holds) held += Math.max(0, Math.min(h.seconds, now - h.at));
    if (this.holds.length > 8) {
      // Holds that are over are folded into one sum.
      for (const h of this.holds) if (now - h.at >= h.seconds) this.past += h.seconds;
      this.holds = this.holds.filter((h) => now - h.at < h.seconds);
    }
    return now - held;
  }
  clear(): void {
    this.holds = [];
    this.past = 0;
  }
}
