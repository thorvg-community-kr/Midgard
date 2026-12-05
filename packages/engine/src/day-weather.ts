// The campaign's weather by day (the user, 2026-12-06: "Day 1 clear weather; Day 2 a little rain at night; Day 3 a
// storm; Day 4 clear weather; Day 5 a little snow at night but clear / snow lies; Day 6 heavy snowfall", then the fire's
// melt, ash falling and ash lying; then of days 2 and 5, "light, weak rain during the DAY ... light, weak snow during
// the day, but clear, not dark"). Posed on the sky in place of the steps' random spells (`poseStepWeather`). Only the
// weather, its strength and the wind are posed here: no rule reads them (the rules read the sky's night and its lying
// snow, which this never touches). Each part eases in over its first seconds so nothing pops. Deterministic, nothing saved.
import { Weather } from './climate';
import { roundOutlook } from './raid-rounds';
import type { TownState } from './town-state';

export interface DaySky {
  weather: Weather;
  intensity: number;
  wind: number;
}
export const dayWeatherRules = {
  /** Seconds a night's rain or snow takes to come in, and the share of the storm's night it clears over. */
  ease: 20,
  stormClears: 0.35,
};
const clear = (wind = 0.15): DaySky => ({ weather: Weather.Clear, intensity: 0, wind });
const ramp = (since: number) => Math.max(0.05, Math.min(1, since / dayWeatherRules.ease));

/** The day's weather now, or undefined outside the days of battle. `swell` (0..1, from the seed) moves the wind. */
export function dayWeather(town: TownState, swell: number): DaySky | undefined {
  const o = roundOutlook(town);
  if (!o) return undefined;
  const night = o.phase === 'night' || o.phase === 'rest',
    // The day whose battle is on, or whose night it is; a dawn already belongs to the day to come.
    day = o.phase === 'dawn' ? o.round + 1 : o.round,
    since = o.since,
    p = night ? since / Math.max(1, since + o.wait) : 0;
  switch (day) {
    case 2:
      // A light, weak rain through the day's battle under a bright sky (the renderer keeps light rain nearly as bright as
      // a clear day); its night clears.
      return night ? clear(0.2) : { weather: Weather.Rain, intensity: 0.18 * ramp(since), wind: 0.25 + 0.1 * swell };
    case 3:
      // A storm through the battle, clearing in its night.
      if (!night) return { weather: Weather.Storm, intensity: 0.7 + 0.25 * swell, wind: 0.6 + 0.3 * swell };
      return p < dayWeatherRules.stormClears
        ? { weather: Weather.Rain, intensity: 0.5 * (1 - p / dayWeatherRules.stormClears) + 0.1, wind: 0.4 }
        : { weather: Weather.Cloudy, intensity: 0, wind: 0.25 };
    case 4:
      return clear(0.2 + 0.15 * swell);
    case 5:
      // Light snow through the day's battle under a bright sky, a light cover lying by its end; its night clears.
      return night ? clear(0.15) : { weather: Weather.Snow, intensity: 0.2 * ramp(since), wind: 0.2 + 0.1 * swell };
    case 6:
      // Heavy snow through the battle, lighter in its night.
      return night ? { weather: Weather.Snow, intensity: 0.35, wind: 0.25 } : { weather: Weather.Snow, intensity: 0.75 + 0.2 * swell, wind: 0.4 + 0.3 * swell };
    default:
      // Days 7 to 9: Muspell's overcast (its ash and embers are the renderer's); before them clear.
      return day >= 7 ? { weather: Weather.Cloudy, intensity: 0, wind: 0.3 + 0.3 * swell } : clear(0.15 + 0.15 * swell);
  }
}
