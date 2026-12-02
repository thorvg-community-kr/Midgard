// A boss's fall is a moment of its own. The user wrote on 2026-12-03, "a boss's death must have a proper presentation
// (right now when a boss dies the level-ups fire at once, rat-a-tat)". So when a boss falls the world stops for a beat
// on the killing blow, then runs slowly and eases back to its pace; the view kicks (`traumaRules`) and leans toward
// where it fell, then back to Odin; its body breaks big and slow by its family (`bossBreak` in `boss-strikes.ts`); its
// name and "Felled" stand a moment on a strip of the interface's paper; and the crumbling wave sweeps the field
// (`raid-rounds.ts`). Every level the fall brings (its own, the crumble's) is held until the moment is over and then
// dealt as one moment of a level gained (`perkCards`), the chip ticking up through them. A press or Esc cuts it short;
// with reduced motion nothing slows or leans. Nothing of it is the engine's or saved: it only paces the world's clock.
import { Align, EventType, Rect, tag } from '../../../../packages/native-ui/src';
import { Cue } from '../../../../packages/native-audio/src/sound-types';
import { bossName, isBoss } from '../../../../packages/engine/src/boss-raids';
import { isSurtr } from '../../../../packages/engine/src/campaign-steps';
import { project, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import type { GameAppState } from './game-app-state';
import type { Sound } from '../../../../packages/native-audio/src/sound-types';

/** The moment's times, in seconds of the frame clock from the fall. */
export const bossFallRules = {
  /** The world stands still on the killing blow. */
  stop: 0.12,
  /** Then runs at this share of its pace, back to whole by `slowUntil` (Surtr's own ending slows it again later, so
   * his eases back by `surtrUntil`). */
  slow: 0.2,
  slowUntil: 1.8,
  surtrUntil: 0.6,
  /** The view leans toward the fall: in by `leanIn`, held, and back to Odin over `leanOut`. */
  leanIn: 0.5,
  leanOut: [1.5, 2.5] as const,
  /** Of the way from Odin to the fall, and at most this share of half the view. */
  leanShare: 0.5,
  leanMost: 0.35,
  /** The name's strip: in, then out. */
  banner: [0.3, 0.6] as const,
  bannerOut: 0.45,
  /** The moment lasts at least this, and past it until the crumbling has swept the field, at most `most`. */
  least: 2.8,
  most: 4.5,
};
interface Fall {
  /** Frame clock at the fall, and now. */
  at: number;
  now: number;
  where: Point;
  name: string;
  surtr: boolean;
  skipped: boolean;
  /** When it ended, -1 while it runs. */
  ended: number;
  /** Odin's level before the fall, for the deal of its levels (`takeFallLevel`); -1 once taken. */
  from: number;
}
interface Watch {
  town: object | null;
  /** The bosses alive last frame: where they stood and what they were. */
  bosses: Map<number, { where: Point; name: string; surtr: boolean }>;
  fall: Fall | null;
  /** Odin's level last frame. */
  level: number;
}
type FallApp = GameAppState & { spatial(cue: Cue, world: Point): Sound };
const watches = new WeakMap<object, Watch>();
const watchOf = (app: object): Watch => {
  let w = watches.get(app);
  if (!w) watches.set(app, (w = { town: null, bosses: new Map(), fall: null, level: -1 }));
  return w;
};
const ease = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
const running = (app: object): Fall | null => {
  const fall = watches.get(app)?.fall;
  return fall && fall.ended < 0 ? fall : null;
};
/** Seconds into the moment. */
const ageOf = (fall: Fall): number => fall.now - fall.at;

/** Once a frame after the world's ticks: notes the bosses afield, sees one fall and ends the moment when it is over. */
export function bossFallFrame(app: FallApp, now: number): void {
  const w = watchOf(app),
    town = app.town;
  if (w.town !== town) Object.assign(w, { town, bosses: new Map(), fall: null, level: -1 });
  const odin = odinOf(town);
  if (!odin || town.combatField || town.titleShowcase) return;
  const alive = new Map<number, { where: Point; name: string; surtr: boolean }>();
  for (const m of town.beasts) if (m.health > 0 && isBoss(m)) alive.set(m.id, { where: { ...m.position }, name: bossName(town, m), surtr: isSurtr(m) });
  for (const [id, seen] of w.bosses) {
    if (alive.has(id) || odin.health <= 0 || odin.downedAt >= 0 || app.ending) continue;
    w.fall = { at: now, now, where: seen.where, name: seen.name, surtr: seen.surtr, skipped: !!app.theme.reducedMotion, ended: -1, from: w.level };
    // A deep impact under its own fall (heard as its slam, `game-combat-sound.ts`).
    const thud = app.spatial(Cue.BossSlam, seen.where);
    thud.pitch = 0.55;
    thud.boss = true;
    thud.gain = Math.fround(Math.max(thud.gain, 0.5));
    app.cues.push(thud);
    break;
  }
  w.bosses = alive;
  w.level = odin.level;
  const fall = w.fall;
  // Its level is for the deal that follows it, not for a later level.
  if (fall && fall.ended >= 0 && now - fall.ended > 5) fall.from = -1;
  if (!fall || fall.ended >= 0) return;
  fall.now = now;
  const t = ageOf(fall),
    swept = !town.beasts.some((m) => m.raider && m.health > 0);
  // The ending takes over at once; else the moment ends once the field is swept, or at its longest.
  if (app.ending || t >= bossFallRules.most || (t >= (fall.skipped ? 0 : bossFallRules.least) && swept)) fall.ended = now;
}
/** The pace of the world's clock under the moment: still on the blow, then slow, easing back. */
export function bossFallPace(app: object): number {
  const fall = running(app);
  if (!fall || fall.skipped) return 1;
  const r = bossFallRules,
    t = ageOf(fall);
  if (t < r.stop) return 0;
  return r.slow + (1 - r.slow) * ease((t - r.stop) / ((fall.surtr ? r.surtrUntil : r.slowUntil) - r.stop));
}
/** The levels of the fall wait while it plays and until the crumbling it set off is over (`perkCards`). */
export const bossFallHolds = (app: object): boolean => running(app) !== null;
/** Odin's level before the last boss fell, once, for the deal of the levels it brought; -1 when there is none. */
export function takeFallLevel(app: object): number {
  const fall = watches.get(app)?.fall;
  if (!fall || fall.from < 0) return -1;
  const from = fall.from;
  fall.from = -1;
  return from;
}
/** Where the follow leans toward the fall, in world pixels from Odin's own aim. */
export function bossFallLean(app: GameAppState): Point {
  const fall = running(app),
    odin = odinOf(app.town);
  if (!fall || fall.skipped || !odin) return { x: 0, y: 0 };
  const r = bossFallRules,
    t = ageOf(fall),
    k = ease(t / r.leanIn) * (1 - ease((t - r.leanOut[0]) / (r.leanOut[1] - r.leanOut[0]))),
    from = project(odin.position.x, odin.position.y),
    to = project(fall.where.x, fall.where.y),
    most = (r.leanMost * Math.min(app.viewWidth, app.viewHeight)) / 2 / app.camera.zoom;
  let x = (to.x - from.x) * r.leanShare,
    y = (to.y - from.y) * r.leanShare;
  const length = Math.hypot(x, y);
  if (length > most) {
    x *= most / length;
    y *= most / length;
  }
  return { x: x * k, y: y * k };
}
/** Cuts the moment short: the world's pace and the view come back at once, the levels still wait for the sweep. True
 * when there was a moment to cut (Esc, `hud-window.ts`). */
export function skipBossFall(app: object): boolean {
  const fall = running(app);
  if (!fall || fall.skipped) return false;
  fall.skipped = true;
  return true;
}
const skip = (app: object): void => void skipBossFall(app);
/** The name of the fallen on a strip of paper, and a press or Esc to cut the moment short. */
export function bossFallHud(app: GameAppState, width: number, height: number): void {
  const fall = running(app);
  if (!fall || app.ending) return;
  const c = app.context,
    screen = new Rect(0, 0, width, height),
    r = bossFallRules,
    t = ageOf(fall),
    end = Math.max(r.least, t + 0.01);
  if (!fall.skipped) {
    c.modal('boss-fall', () => skip(app));
    c.control('boss-fall/skip', screen, (e) => { if (e.type === EventType.Activate) skip(app); }, true, false);
  }
  const shown = app.theme.reducedMotion ? (t < r.least ? 1 : 0) : fall.skipped ? 0 : ease((t - r.banner[0]) / (r.banner[1] - r.banner[0])) * (1 - ease((t - (end - r.bannerOut)) / r.bannerOut));
  if (shown > 0) {
    const size = Math.min(28, Math.max(18, width / 22)),
      small = Math.round(size * 0.55),
      w = Math.min(width - 32, Math.max(c.textWidth(fall.name, size, true), c.textWidth('Felled', small, true)) + 64),
      h = Math.round(size * 1.5 + small * 1.7),
      // Under the top band and the run's tally.
      strip = new Rect(Math.round((width - w) / 2), Math.round(Math.max(96, height * 0.17)) - Math.round((1 - shown) * 10), Math.round(w), h);
    c.layer(screen, () => {
      tag(c, strip, { cut: 6, lip: 3 });
      c.text(new Rect(strip.x, strip.y + 6, strip.w, size * 1.3), fall.name, app.theme.ink, size, true, Align.Center);
      c.text(new Rect(strip.x, strip.y + 6 + size * 1.3, strip.w, small * 1.5), 'Felled', app.theme.inkMuted, small, true, Align.Center);
    }, Math.round(255 * shown));
  }
  c.requestAnimationFrame();
}
