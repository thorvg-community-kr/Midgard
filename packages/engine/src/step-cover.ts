// The campaign's lying cover by the day (2026-12-06): what the land shows is what the walk feels. The frost's snow
// lies lightly by the end of day 5's battle and whole through day 6, melts over day 7, then ash lies from day 8
// (`ash-lies.ts` in the renderer draws it). The engine's lying snow (`Sky.settle`, read by the walk's snow drag)
// follows the same schedule (`settleStepCover`). Derived from the day and the time into it, nothing kept or saved.
import { shownStep } from './campaign-steps';
import { roundOutlook } from './raid-rounds';
import type { TownState } from './town-state';

export const stepCoverRules = {
  /** The day the frost's snow melts over (its battle), and the first day ash lies. */
  meltDay: 7,
  ashDay: 8,
  /** Seconds into a day's battle the cover takes to lie whole (day 6's snow, the first ash day's ash). */
  settle: 60,
  /** Share of the melting day's battle the first light ash begins to fall at, and how thick it falls by its end. */
  fallFrom: 0.6,
  fallFirst: 0.35,
  /** The light cover day 5's light snow lays by the end of its battle. */
  light: 0.4,
  /** Flat steps the cover comes and goes in. */
  steps: 10,
};
const stepped = (k: number) => Math.round(Math.max(0, Math.min(1, k)) * stepCoverRules.steps) / stepCoverRules.steps;
/** The cover now: snow, ash, how thick ash falls, and `own` when the schedule speaks (the campaign's days). */
export function stepCover(town: TownState): { snow: number; ash: number; fall: number; own: boolean } {
  const none = { snow: 0, ash: 0, fall: 0, own: false };
  const step = shownStep(town);
  if (step < 1 && !town.peace) return none;
  const o = roundOutlook(town);
  if (!o) return none;
  const r = stepCoverRules,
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
  return at(0, stepped(lies), town.peace ? 0 : 1);
}
/** Lays the scheduled snow on the sky, so the walk's snow drag is what is seen; ash drags nobody. Call after
 * `poseStepWeather`. True when the schedule spoke. */
export function settleStepCover(town: TownState): boolean {
  const cover = stepCover(town);
  if (!cover.own) return false;
  town.weather().settle(cover.snow);
  return true;
}
