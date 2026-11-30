// The day and the night of the rounds' experiment (`raid-rounds.ts`): the round is the day and the breather the night,
// as the Edda has it (the Einherjar arm each morning, fight on the field by day and come home in the evening to eat
// and drink together: Gylfaginning 41; the user, 2026-12-01: "Let's go with this."). The calendar keeps its own clock
// (a day of `TownState.secondsPerDay`, which the save, the seasons, the renewal and the daily work read), so nothing of
// it changes: only the hour shown and lit, the town's `dayFraction`, follows the rounds. Through a round it runs from
// sunrise toward sunset, slowing to a stand just short of sunset until the round is over; through a breather dusk
// falls at once and the night runs from sunset to the next sunrise as the breather ends. It always runs forward, never faster than `fastest`, so the light
// never pops. Transient: a load starts again from the calendar's own hour.
import { dayCycle } from './day-cycle';
import type { TownState } from './town-state';

export const roundSkyRules = {
  /** Days of the presented hour a second at most: a dawn called early, or a round cleared, eases over a few seconds. */
  fastest: 0.12,
  /** Seconds a day takes from sunrise to just short of sunset, if its round is not over before. */
  day: 110,
  /** Share of the day short of sunset where the hour stands while a round is still open. */
  stands: 0.06,
};
interface Shown {
  hour: number;
  at: number;
  /** The rounds as they last told it: a round open (the day), else the breather (the night) that ends at `ends`. */
  battle: boolean;
  ends: number;
}
const shown = new WeakMap<TownState, Shown>();
/** The rounds tell the sky where they stand: a round open, or a breather that ends at `ends` on the clock. */
export function tellSky(town: TownState, battle: boolean, ends: number, calendarHour: number): void {
  const s = shown.get(town);
  if (!s) shown.set(town, { hour: calendarHour, at: town.time, battle, ends });
  else [s.battle, s.ends] = [battle, ends];
}
/** Forgets the presented hour: the calendar's own shows again (the switch turned off). */
export const forgetSky = (town: TownState): void => void shown.delete(town);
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
      most = roundSkyRules.fastest * dt,
      daylight = sunset - sunrise;
    let step: number;
    if (s.battle) {
      // In the night still (a dawn called early): on to sunrise first; then toward sunset, standing short of it.
      if (ahead(s.hour, sunrise) < ahead(s.hour, sunset)) step = Math.min(ahead(s.hour, sunrise) + 1e-4, most);
      else step = Math.min(Math.max(0, ahead(s.hour, sunset) - roundSkyRules.stands * daylight), (daylight / roundSkyRules.day) * dt, most);
    } else {
      // Still day (a day held early): dusk falls quickly; then through the night to sunrise as the breather ends.
      const left = ahead(s.hour, sunrise),
        wait = Math.max(0, s.ends - town.time);
      if (ahead(s.hour, sunset) < left) step = Math.min(ahead(s.hour, sunset) + 1e-4, most);
      else step = wait <= 0 ? Math.min(left, most) : Math.min(most, (left * dt) / Math.max(dt, wait));
    }
    s.hour = wrap(s.hour + step);
    s.at = town.time;
  }
  return s.hour;
}
