// What Odin's stock sounds like: a soft wooden clack when a tree child is handed gear, folded into one when many are
// handed at once, and the stock panel's lid lifted and set down. A finished item arriving is its notice's cue
// (`noticeCue`).
import type { Point } from '../../../../packages/engine/src/geometry';
import { heldGear } from '../../../../packages/engine/src/odin-stock';
import type { Person } from '../../../../packages/engine/src/person';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import type { Town } from '../../../../packages/engine/src/town';
import { Cue, Sound } from '../../../../packages/native-audio/src';
import type { SproutSoundApp } from './sprout-sound';
import { stockOpen } from './stock-panel';

export const stockSoundRules = {
  /** Seconds between two clacks; hand-outs inside the gap are folded into the next one. */
  clackGap: 0.14,
  /** A folded hand-out is forgotten after this long without a clack to carry it. */
  foldKeep: 0.4,
  /** What each folded hand-out adds: level, and weight as a lower pitch; past `foldMost` it adds nothing. */
  foldGain: 0.08,
  foldWeight: 0.015,
  foldMost: 5,
  clackLevel: 0.8,
  /** The panel's lid, as loud as opening anything else. */
  panelLevel: 0.55,
};
interface Held {
  at: number;
  gear: string;
}
class StockSoundState {
  held = new Map<number, Held>();
  /** Hand-outs not yet heard, since when, and where the first of them stood. */
  waiting = 0;
  waitingSince = -1;
  where: Point = { x: 0, y: 0 };
  clackedAt = -1;
  open = false;
  constructor(readonly town: Town) {}
}
const states = new WeakMap<SproutSoundApp, StockSoundState>();
const gearOf = (p: Person): string =>
  heldGear(p)
    .map((item) => item.id)
    .sort()
    .join(',');
/** True when `now` holds something `before` did not: a hand-over, not a giving back. */
function gained(before: string, now: string): boolean {
  const had = new Set(before ? before.split(',') : []);
  return !!now && now.split(',').some((id) => !had.delete(id));
}
export function stockSounds(app: SproutSoundApp, seconds: number): void {
  const town = app.town;
  let state = states.get(app);
  const fresh = !state || state.town !== town;
  if (!state || fresh) {
    state = new StockSoundState(town);
    state.open = stockOpen(app);
    states.set(app, state);
  }
  const rules = stockSoundRules,
    open = stockOpen(app);
  if (open !== state.open) {
    state.open = open;
    if (app.cues.length < 32) app.cues.push(new Sound(open ? Cue.StockOpen : Cue.StockClose, rules.panelLevel));
  }
  const seen = new Set<number>();
  let first: Person | null = null,
    handed = 0;
  for (const p of town.people()) {
    if (!isSprout(p)) continue;
    seen.add(p.id);
    const known = state.held.get(p.id);
    // Gear changes only when it is handed or given back, which marks the unit; only then is it looked at.
    if (known && known.at === p.gearedAt) continue;
    const gear = gearOf(p);
    // Someone just made, or a town just opened, is not heard taking what it already holds.
    if (known && !fresh && gained(known.gear, gear) && app.renderer.visible(p.position)) {
      first ??= p;
      ++handed;
    }
    state.held.set(p.id, { at: p.gearedAt, gear });
  }
  for (const id of state.held.keys()) if (!seen.has(id)) state.held.delete(id);
  if (first) {
    if (!state.waiting) state.waitingSince = seconds;
    state.waiting += handed;
    state.where = { ...first.position };
  }
  if (state.waiting && seconds - state.waitingSince > rules.foldKeep) state.waiting = 0;
  if (!state.waiting || seconds - state.clackedAt < rules.clackGap) return;
  // One clack for all that waited: a little fuller and lower for each, never one a unit.
  const more = Math.min(rules.foldMost, state.waiting - 1),
    sound = app.spatial(Cue.GearClack, state.where);
  sound.gain = Math.fround(Math.min(1, sound.gain * rules.clackLevel * (1 + rules.foldGain * more)));
  sound.pitch = Math.fround(1 - rules.foldWeight * more);
  state.waiting = 0;
  state.clackedAt = seconds;
  if (sound.gain > 0.03 && app.cues.length < 32) app.cues.push(sound);
}
