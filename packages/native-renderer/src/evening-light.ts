// The light of the day's battle runs like an afternoon into evening (the user, 2026-12-06: "it gradually gets darker
// during the boss fight or toward the end, and when it is cleared it becomes night"). A picture only: the engine's sky,
// whose night the rules read (the flow's night multiplier, wildlife, vision, Thor), is never changed; the renderer
// lights the world by the deeper of the sky's night and this evening. Through the battle's last third (a boss day's
// from its half, when the boss comes) the light deepens in flat steps to a twilight; a fight going on past the day's end
// holds that twilight; once the day is held the sky's own night rises past it.
import { roundOutlook } from '../../engine/src/raid-rounds';
import { roundsOn } from '../../engine/src/battle-state';
import { Climate } from '../../engine/src/climate';
import { coverClimate } from './ash-lies';
import type { Town } from '../../engine/src/town';

export const eveningRules = {
  /** Share of the day's battle the evening begins at, and on a boss day. */
  from: 0.67,
  bossFrom: 0.5,
  /** The night's share the light stands at by the battle's end and through a fight going on past it. */
  twilight: 0.45,
  /** Flat steps the deepening is cut into. */
  steps: 6,
  /** Seconds into a night the twilight is kept, while the sky's night rises past it. */
  settle: 3,
};

/** The evening's night share now, 0 outside a battle's end. */
export function eveningNight(town: Town): number {
  if (!roundsOn(town)) return 0;
  const o = roundOutlook(town);
  if (!o) return 0;
  const r = eveningRules;
  if (o.phase === 'dusk') return r.twilight;
  // Held: the sky's own night rises past the twilight within a second or two; until then it stands at the twilight.
  if (o.phase === 'night') return o.round > 0 && o.since < r.settle ? r.twilight : 0;
  if (o.phase !== 'round') return 0;
  const length = o.since + o.wait,
    p = length > 0 ? o.since / length : 1,
    from = o.boss ? r.bossFrom : r.from,
    k = Math.max(0, Math.min(1, (p - from) / (1 - from)));
  return (r.twilight * Math.ceil(k * r.steps - 1e-6)) / r.steps;
}

/** The climate the world is lit by: the sky's, its night no lighter than the evening's. */
export function litClimate(town: Town): Readonly<Climate> {
  const climate = coverClimate(town),
    evening = eveningNight(town);
  return evening > climate.night ? Object.assign(Object.create(Climate.prototype) as Climate, climate, { night: evening }) : climate;
}
