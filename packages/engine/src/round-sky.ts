// The day and the night of the rounds' experiment (`raid-rounds.ts`), as the Edda has it (the Einherjar arm each
// morning, fight on the field by day and come home in the evening: Gylfaginning 41). The calendar keeps its own clock
// (a day of `TownState.secondsPerDay`, which the save, the seasons, the renewal and the daily work read), so nothing of
// it changes: only the hour shown and lit, the town's `dayFraction`, follows the rounds. At dawn it stands just after
// sunrise while the player prepares (the user, 2026-12-01: "by day time stops for a while"); through the day's battle it
// runs from sunrise to sunset as the day's clock runs; at dusk it stands at sunset until the last are fought out; through
// the night it runs on to the next sunrise. It always runs forward, never faster than `fastest`, so the light never
// pops. Transient: a load starts again from the calendar's own hour.
import type { DayPhase } from './battle-state';
import { dayCycle } from './day-cycle';
import type { TownState } from './town-state';

export const roundSkyRules = {
  /** Days of the presented hour a second at most, so a change of phase eases over a few seconds. */
  fastest: 0.12,
  /** How far past sunrise the dawn stands, and how far short of sunset the day ends. */
  dawn: 0.015,
  dusk: 0.01,
};
interface Shown {
  hour: number;
  at: number;
  phase: DayPhase;
  /** How far through the day's battle or the night, from 0 to 1. */
  progress: number;
}
const shown = new WeakMap<TownState, Shown>();
/** The rounds tell the sky where they stand. */
export function tellSky(town: TownState, phase: DayPhase, progress: number, calendarHour: number): void {
  const s = shown.get(town);
  if (!s) shown.set(town, { hour: calendarHour, at: town.time, phase, progress });
  else [s.phase, s.progress] = [phase, progress];
}
/** The hour a new game of the rounds opens at, before the rounds have looked at it: the small hours, by starlight. */
export const firstNightHour = 0.05;
/** A new game's sky is posed at night before its first frame is drawn, so the light never flips from day to night. */
export function poseFirstNight(town: TownState): void {
  if (!shown.has(town)) shown.set(town, { hour: firstNightHour, at: town.time, phase: 'night', progress: 0.9 });
}
const wrap = (v: number) => v - Math.floor(v);
/** How far forward from `from` the next `to` lies on the day's circle, in days. */
const ahead = (from: number, to: number) => wrap(to - wrap(from));
/** The hour shown, as a share of the day; undefined when the rounds do not lead the sky. */
export function shownHour(town: TownState, year: number): number | undefined {
  const s = shown.get(town);
  if (!s) return undefined;
  const dt = town.time - s.at;
  if (dt > 0) {
    const { sunrise, sunset } = dayCycle(year, 0.5),
      daylight = sunset - sunrise,
      p = Math.max(0, Math.min(1, s.progress)),
      target =
        s.phase === 'dawn' ? sunrise + roundSkyRules.dawn
        : s.phase === 'round' ? sunrise + roundSkyRules.dawn + (daylight - roundSkyRules.dawn - roundSkyRules.dusk) * p
        : s.phase === 'dusk' ? sunset - roundSkyRules.dusk
        : sunset + (1 - daylight) * p,
      gap = ahead(s.hour, target);
    // A target a little behind (the same phase standing) is waited for; one ahead is gone to, forward only.
    if (gap < 0.75) s.hour = wrap(s.hour + Math.min(gap, roundSkyRules.fastest * dt));
    s.at = town.time;
  }
  return s.hour;
}
