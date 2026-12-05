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
  /** Flat steps the cover comes and goes in, so the scenery's look is swept again only at each. */
  steps: 10,
};
/** A climate the land is drawn with: `ash` 1 when its cover is ash. */
export type CoverClimate = Climate & { ash?: number };
/** How far the ending has brought the land to life (`WorldRenderer.ending.land`): the ash goes with it. */
export const ashEnding = { land: 0 };
const stepped = (k: number) => Math.round(Math.max(0, Math.min(1, k)) * ashLiesRules.steps) / ashLiesRules.steps;

/** The pictured cover now: the frost's snow melting over day 7, then ash from day 8. */
export function pictured(town: Town): { snow: number; ash: number; fall: number } {
  const none = { snow: 0, ash: 0, fall: 0 };
  if (shownStep(town) !== 2 && !town.peace) return none;
  const o = roundOutlook(town);
  if (!o) return none;
  const r = ashLiesRules,
    battle = o.phase === 'round' || o.phase === 'dusk',
    // The day being fought, or the one the night (and its dawn) leads to.
    day = battle ? o.round : o.round + 1,
    p = o.phase === 'round' ? o.since / Math.max(1, o.since + o.wait) : o.phase === 'dusk' ? 1 : 0;
  // Late on the melting day a light ash begins to fall; it lies only from the next.
  if (day === r.meltDay) return { snow: stepped(1 - p), ash: 0, fall: town.peace ? 0 : Math.max(0, Math.min(1, (p - r.fallFrom) / (1 - r.fallFrom))) * r.fallFirst };
  if (day < r.ashDay) return none;
  // The night before the first ash day is still bare; the ash lies over that day's first minute.
  const lies = day > r.ashDay ? 1 : !battle ? 0 : o.phase === 'round' ? o.since / r.settle : 1;
  return { snow: 0, ash: stepped(stepped(lies) * (1 - ashEnding.land)), fall: town.peace ? 0 : day > r.ashDay || battle ? 1 : r.fallFirst };
}
/** The climate the land's cover is drawn with. */
export function coverClimate(town: Town): Readonly<CoverClimate> {
  const climate = town.climate(), { snow, ash } = pictured(town);
  if (ash > climate.snow) return Object.assign(Object.create(Climate.prototype) as Climate, climate, { snow: ash, ash: 1 });
  if (snow > climate.snow) return Object.assign(Object.create(Climate.prototype) as Climate, climate, { snow });
  return climate;
}
export const isAsh = (climate: object): boolean => !!(climate as { ash?: number }).ash;
