// Muspell's ash lies on the land as the frost's snow did (the user, 2026-12-06: "In the last, fire step, how about ash
// piling up like snow? Ash falls like snow falling, and it piles up.", then "On day 7 the snow melts, and from day 8 it
// turns ash-grey."). A picture only: the engine's lying snow (`Sky.settle`, read by the walk's snow drag) is never
// changed. The renderer draws the land's cover by `coverClimate`: its `snow` is the deeper of the engine's and the
// pictured cover, and `ash` says the cover is ash. Derived from the day and the time into it, nothing kept or saved.
import { shownStep } from '../../engine/src/campaign-steps';
import { roundOutlook } from '../../engine/src/raid-rounds';
import { Climate } from '../../engine/src/climate';
import type { Town } from '../../engine/src/town';

export const ashLiesRules = {
  /** The day the frost's snow melts over (its battle), and the first day ash lies. */
  meltDay: 7,
  ashDay: 8,
  /** Seconds into the first ash day's battle the ash takes to lie whole. */
  settle: 60,
  /** Share of the melting day's battle the first light ash begins to fall at, and how thick it falls by its end. */
  fallFrom: 0.6,
  fallFirst: 0.35,
  /** The light cover day 5's light snow lays by the end of its battle. */
  light: 0.4,
  /** Flat steps the cover comes and goes in, so the scenery's look is swept again only at each. */
  steps: 10,
};
/** A climate the land is drawn with: `ash` 1 when its cover is ash. */
export type CoverClimate = Climate & { ash?: number };
/** How far the ending has brought the land to life (`WorldRenderer.ending.land`): the ash goes with it. */
export const ashEnding = { land: 0 };
const stepped = (k: number) => Math.round(Math.max(0, Math.min(1, k)) * ashLiesRules.steps) / ashLiesRules.steps;

/** The pictured cover now, by the campaign's day (`day-weather.ts` poses its sky): the frost's snow lying lightly by
 * the end of day 5's battle and whole through day 6, melting over day 7, then ash from day 8. `own` when the picture stands in place
 * of the engine's lying snow, which goes by the steps (it lies through days 4 to 6 for the walk's drag). */
export function pictured(town: Town): { snow: number; ash: number; fall: number; own: boolean } {
  const none = { snow: 0, ash: 0, fall: 0, own: false };
  const step = shownStep(town);
  if (step < 1 && !town.peace) return none;
  const o = roundOutlook(town);
  if (!o) return none;
  const r = ashLiesRules,
    night = o.phase === 'night' || o.phase === 'rest',
    // The day whose battle is on, or whose night it is; a dawn already belongs to the day to come.
    day = o.phase === 'dawn' ? o.round + 1 : o.round,
    p = o.phase === 'round' ? o.since / Math.max(1, o.since + o.wait) : night ? o.since / Math.max(1, o.since + o.wait) : o.phase === 'dusk' ? 1 : 0,
    at = (snow: number, ash = 0, fall = 0) => ({ snow: stepped(snow), ash: stepped(ash), fall, own: true });
  if (day <= 4) return at(0);
  if (day === 5) return at(night || o.phase === 'dusk' ? r.light : o.phase === 'round' ? r.light * p : 0);
  if (day === 6) return at(night || o.phase === 'dusk' ? 1 : r.light + (1 - r.light) * Math.min(1, o.since / r.settle));
  // Late on the melting day a light ash begins to fall; it lies only from the next.
  if (day === r.meltDay)
    return night ? at(0, 0, town.peace ? 0 : r.fallFirst) : at(1 - p, 0, town.peace ? 0 : Math.max(0, Math.min(1, (p - r.fallFrom) / (1 - r.fallFrom))) * r.fallFirst);
  const lies = day > r.ashDay || night || o.phase === 'dusk' ? 1 : o.phase === 'round' ? o.since / r.settle : 0;
  return at(0, stepped(lies) * (1 - ashEnding.land), town.peace ? 0 : 1);
}
/** The climate the land's cover is drawn with. */
export function coverClimate(town: Town): Readonly<CoverClimate> {
  const climate = town.climate(), { snow, ash, own } = pictured(town);
  if (ash > 0 && ash >= snow) return Object.assign(Object.create(Climate.prototype) as Climate, climate, { snow: ash, ash: 1 });
  const shown = own ? snow : Math.max(snow, climate.snow);
  return shown === climate.snow ? climate : Object.assign(Object.create(Climate.prototype) as Climate, climate, { snow: shown });
}
export const isAsh = (climate: object): boolean => !!(climate as { ash?: number }).ash;
