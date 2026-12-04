// A fallen tree child taken up to Valhalla (the user, 2026-12-05): its body gives way into leaves, its soul rises.
import { hash01 } from '../../engine/src/numeric';
import { odinOf } from '../../engine/src/odin-identity';
import type { Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { burstAt } from './particles/particle-emitters';
import type { WorldRendererState } from './world-renderer-state';

export const valhallaRules = {
  /** Which study the user is shown: the body giving way, the soul rising, or both. */
  variant: 'soul' as 'body' | 'soul' | 'both',
  /** Whether a valkyrie's feather may drift down (merged ones always, others one in `featherShare`). */
  feather: true,
  featherShare: 3,
  /** Full falls a second anywhere; past them only a smaller soul, except within `near` tiles of Odin. */
  fullPerSecond: 3,
  near: 8,
  lesser: 0.75,
  /** The soul and its motes by tier (1 to 3). */
  tierScale: [1, 1, 1.25, 1.5],
};
const recent = new WeakMap<WorldRendererState, number[]>();
if (typeof location !== 'undefined') {
  const v = new URLSearchParams(location.search).get('valhalla');
  if (v === 'body' || v === 'soul' || v === 'both') valhallaRules.variant = v;
}

/** A visible tree child lost at `at`: what its fall shows, rationed in a crowd. */
export function valhallaRise(s: WorldRendererState, town: Town, at: Point, id: number, time: number, tier: number): void {
  const r = valhallaRules, seed = town.map().seed();
  const times = (recent.get(s) ?? []).filter((t) => time - t < 1 && t <= time);
  const odin = odinOf(town);
  const near = !!odin && Math.hypot(odin.position.x - at.x, odin.position.y - at.y) <= r.near;
  const full = near || times.length < r.fullPerSecond;
  if (full) times.push(time);
  recent.set(s, times);
  const scale = (r.tierScale[tier] ?? 1) * (full ? 1 : r.lesser), body = r.variant !== 'soul', soul = r.variant !== 'body';
  // The old puff stood at the soul's head like a cloud (the user, 2026-12-05): only a fall without a soul keeps it.
  if (!soul && !full) burstAt(s, town, 'sprout-gone', { foot: at, lift: 6, seed: id, at: time });
  if (body && full) {
    if (!soul) burstAt(s, town, 'valhalla-slump', { foot: at, lift: 5, seed: id, at: time });
    burstAt(s, town, 'valhalla-leaf', { foot: at, lift: 11, seed: id, at: time + (soul ? 0 : 0.16), change: soul ? undefined : { count: 7 } });
  }
  if (!soul) return;
  burstAt(s, town, 'valhalla-soul', { foot: at, lift: 2, seed: id, at: time + 0.05, scale });
  if (!full) return;
  burstAt(s, town, 'valhalla-streak', { foot: at, lift: 4, seed: id, at: time + 0.05, scale });
  burstAt(s, town, 'valhalla-mote', { foot: at, lift: 6, seed: id, at: time + 0.1, scale });
  if (r.feather && (tier >= 2 || hash01(seed, id, 0xfea7) < 1 / r.featherShare))
    burstAt(s, town, 'valhalla-feather', { foot: at, lift: 34 * scale, seed: id, at: time + 0.7 });
}
