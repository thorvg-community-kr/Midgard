// The dawn is coming (the user, 2026-12-05: "When the next day is about to come, we need UX that warns (get ready) more
// loudly, in a nail-biting way."): through every night, at 30 s left the words "Dawn in 30 s" rise once over the world;
// in the last `count` seconds the night's remaining seconds stand large under the run's card in edged lettering over
// "Get ready", gilt at first and in the danger ink for the last `danger`, each second popping in with a swell; the
// last `ticks` seconds are each a dry click rising in pitch, and on a phone the last `buzz` a short pulse. The number
// is the engine's night remaining; the animation is on the frame clock. It never takes a press or stops the world, and
// it is drawn under the level's cards and skipped while a modal window stands. With reduced motion it does not swell.
import { Rect } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import { roundOutlook } from '../../../../packages/engine/src/raid-rounds';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { floatingWords, inkOf } from './floating-words';
import { buzz } from './haptics';
import type { GameHudApp } from './game-hud-contract';

export const dawnWarningRules = {
  /** The single heads-up, its seconds left and how long its words stand. */
  heads: 30,
  headsShown: 1.8,
  /** The large countdown from this many seconds left; the danger ink, the clicks and the pulses for the last few. */
  count: 10,
  danger: 5,
  ticks: 5,
  buzz: 3,
  /** A second's pop: from `pop` times the size back to whole over `popSeconds`. */
  pop: 1.45,
  popSeconds: 0.25,
  /** The click's level and its pitch, rising by `rise` each second nearer dawn. */
  gain: 0.55,
  pitch: 1,
  rise: 0.08,
  pulse: 35,
};
interface Watch {
  town: object;
  /** The whole seconds left last seen, the frame time it changed, and when the heads-up was seen. */
  shown: number;
  at: number;
  heads: number;
}
const watches = new WeakMap<object, Watch>();
const ease = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
export function dawnWarningHud(app: GameHudApp, width: number, height: number): void {
  const c = app.context,
    r = dawnWarningRules,
    rounds = roundOutlook(app.town),
    now = c.time();
  let w = watches.get(app);
  if (!w || w.town !== app.town) watches.set(app, (w = { town: app.town, shown: -1, at: -1e9, heads: -1e9 }));
  if (!rounds || rounds.phase !== 'night' || rounds.wait <= 0 || rounds.wait > r.heads + 1) {
    w.shown = -1;
    return;
  }
  const left = Math.ceil(rounds.wait);
  if (left !== w.shown) {
    // Only a second counted down is told: a load or a jump into the night says nothing of the seconds it skipped.
    const counted = w.shown === left + 1;
    w.shown = left;
    w.at = now;
    if (counted && left === r.heads) w.heads = now;
    if (counted && left <= r.ticks) {
      const s = new Sound(Cue.Click, r.gain);
      s.pitch = r.pitch + r.rise * (r.ticks - left);
      app.cues.push(s);
    }
    if (counted && left <= r.buzz) buzz(left === 1 ? [30, 60, 30] : r.pulse);
  }
  if (c.inModal()) return;
  const still = !!app.theme.reducedMotion,
    top = Math.round(Math.max(170, height * 0.19));
  if (now - w.heads < r.headsShown) {
    const t = now - w.heads,
      shown = still ? 1 : ease(t / 0.25) * (1 - ease((t - (r.headsShown - 0.4)) / 0.4)),
      size = Math.round(Math.min(30, Math.max(22, width / 18)) * (still ? 1 : 1 + 0.2 * Math.max(0, 1 - t / 0.3)));
    c.layer(new Rect(0, 0, width, height), () => floatingWords(c, new Rect(0, top, width, size + 8), `Dawn in ${r.heads} s`, inkOf(palette.gilt.lit), size), Math.round(255 * shown));
    c.requestAnimationFrame();
  }
  if (left > r.count) return;
  const t = now - w.at,
    pop = still ? 1 : 1 + (r.pop - 1) * (1 - ease(t / r.popSeconds)),
    big = Math.round(Math.min(96, Math.max(64, width / 7)) * pop),
    danger = left <= r.danger,
    ink = inkOf(danger ? palette.fire.lit : palette.gilt.lit),
    word = Math.round(Math.min(22, Math.max(16, width / 28))),
    base = Math.round(Math.min(96, Math.max(64, width / 7)));
  floatingWords(c, new Rect(0, top + (base - big) / 2, width, big + 8), `${left}`, ink, big);
  floatingWords(c, new Rect(16, top + base + 14, width - 32, word + 8), left <= 1 ? 'The horde comes!' : 'Get ready', inkOf(palette.limewash.lit), word);
  c.requestAnimationFrame();
}
