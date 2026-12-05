// Muspell's ash lies on the land as the frost's snow did (the user, 2026-12-06: "In the last, fire step, how about ash
// piling up like snow? Ash falls like snow falling, and it piles up.", then "On day 7 the snow melts, and from day 8 it
// turns ash-grey."). The schedule is the engine's (`step-cover.ts`), which lays the same snow for the walk's drag. The renderer draws the land's cover by `coverClimate`: its `snow` is the deeper of the engine's and the
// pictured cover, and `ash` says the cover is ash. Derived from the day and the time into it, nothing kept or saved.
import { stepCover, stepCoverRules } from '../../engine/src/step-cover';
import { Climate } from '../../engine/src/climate';
import type { Town } from '../../engine/src/town';

/** The schedule's numbers (`stepCoverRules` in the engine). */
export const ashLiesRules = stepCoverRules;
/** A climate the land is drawn with: `ash` 1 when its cover is ash. */
export type CoverClimate = Climate & { ash?: number };
/** How far the ending has brought the land to life (`WorldRenderer.ending.land`): the ash goes with it. */
export const ashEnding = { land: 0 };

/** The pictured cover now: the engine's schedule (`stepCover`), the ash going with the ending's land. */
export function pictured(town: Town): { snow: number; ash: number; fall: number; own: boolean } {
  const c = stepCover(town);
  return c.ash > 0 ? { ...c, ash: c.ash * (1 - ashEnding.land) } : c;
}
/** The climate the land's cover is drawn with. */
export function coverClimate(town: Town): Readonly<CoverClimate> {
  const climate = town.climate(), { snow, ash, own } = pictured(town);
  if (ash > 0 && ash >= snow) return Object.assign(Object.create(Climate.prototype) as Climate, climate, { snow: ash, ash: 1 });
  const shown = own ? snow : Math.max(snow, climate.snow);
  return shown === climate.snow ? climate : Object.assign(Object.create(Climate.prototype) as Climate, climate, { snow: shown });
}
export const isAsh = (climate: object): boolean => !!(climate as { ash?: number }).ash;
