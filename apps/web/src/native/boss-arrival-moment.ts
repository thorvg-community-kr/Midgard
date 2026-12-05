// A boss coming into view is a moment of its own, the fall's twin (`boss-fall-moment.ts`): the world slows for half a
// second, the view leans toward it and holds a beat before it eases back to Odin, and its name stands on a strip of the
// interface's paper under the run's card. It never blocks a press or a key: Odin is steered all through it, and the
// slowing passes within a second. With reduced motion only the name shows. Nothing of it is the engine's or saved: it
// paces the world's clock as the fall does, every tick of the same length.
import { Align, Rect, tag } from '../../../../packages/native-ui/src';
import { bossName, isBoss } from '../../../../packages/engine/src/boss-raids';
import { project, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import type { GameAppState } from './game-app-state';
import { bossFallHolds } from './boss-fall-moment';
import { pointAtWorld } from './first-hints';
import { footWindowTop } from './panel-places';
import { topBand } from './game-windows';
import { monsterHeight } from '../../../../packages/native-renderer/src/monster-rank-look';

/** The moment's times, in seconds of the frame clock from the boss first seen. */
export const bossArrivalRules = {
  /** The world eases down to `slow` of its pace by `slowIn`, holds to `slowHold` and is whole again by `slowOut`. */
  slow: 0.4,
  slowIn: 0.15,
  slowHold: 0.55,
  slowOut: 0.95,
  /** The view leans toward the boss: in by `leanIn`, held, back to Odin over `leanOut`. */
  leanIn: 0.6,
  leanOut: [1.4, 2.0] as const,
  /** Of the way from Odin to the boss, and at most this share of half the view, so Odin stays in sight. */
  leanShare: 0.6,
  leanMost: 0.4,
  /** The name's strip: in, then out by `end`. */
  banner: [0.2, 0.5] as const,
  bannerOut: 0.45,
  end: 2.6,
  /** Screen pixels its body must stand inside the screen's edges, the top band and what stands at the foot. */
  inset: 24,
  /** Seconds after a boss first stands afield, unseen, before a chevron at the screen's edge points toward it. */
  cueAfter: 3,
};
interface Arrival {
  id: number;
  at: number;
  now: number;
  name: string;
  /** Where it stood when last seen alive. */
  where: Point;
  still: boolean;
}
interface Watch {
  town: object | null;
  seen: Set<number>;
  /** When each boss not yet seen was first afield, by the world's clock. */
  afield: Map<number, number>;
  now: number;
  arrival: Arrival | null;
}
const watches = new WeakMap<object, Watch>();
const ease = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
const running = (app: object): Arrival | null => {
  const a = watches.get(app)?.arrival;
  return a && a.now - a.at < bossArrivalRules.end ? a : null;
};

/** Once a frame after the world's ticks: a boss not seen before that is now in view begins the moment. */
export function bossArrivalFrame(app: GameAppState, now: number): void {
  let w = watches.get(app);
  if (!w) watches.set(app, (w = { town: null, seen: new Set(), afield: new Map(), now: 0, arrival: null }));
  const town = app.town;
  if (w.town !== town) Object.assign(w, { town, seen: new Set(), afield: new Map(), now: 0, arrival: null });
  w.now = now;
  const odin = odinOf(town);
  if (!odin || town.combatField || town.titleShowcase) return;
  if (w.arrival) {
    w.arrival.now = now;
    const boss = town.creature(w.arrival.id);
    if (boss && boss.health > 0) w.arrival.where = { ...boss.position };
    if (now - w.arrival.at >= bossArrivalRules.end) w.arrival = null;
  }
  if (w.arrival || app.ending || bossFallHolds(app)) return;
  for (const m of town.beasts) {
    if (m.health <= 0 || !isBoss(m) || w.seen.has(m.id)) continue;
    if (!w.afield.has(m.id)) w.afield.set(m.id, town.time);
    // The map is all in sight (no fog of war), so "in view" is its body on the screen, clear of the bands.
    if (!onScreen(app, m)) continue;
    w.seen.add(m.id);
    w.afield.delete(m.id);
    w.arrival = { id: m.id, at: now, now, name: bossName(town, m), where: { ...m.position }, still: !!app.theme.reducedMotion };
    break;
  }
}
/** Its whole body stands on the screen, inside the top band, the foot's menu or window and an inset. */
function onScreen(app: GameAppState, m: Parameters<typeof monsterHeight>[1]): boolean {
  const z = app.camera.zoom,
    feet = app.camera.toScreen(project(m.position.x, m.position.y), app.viewWidth, app.viewHeight),
    tall = monsterHeight(app.town, m) * z,
    inset = bossArrivalRules.inset,
    top = topBand(app as never) + inset,
    bottom = (footWindowTop(app as never, app.viewHeight) ?? app.viewHeight) - inset;
  return feet.x > inset + tall * 0.4 && feet.x < app.viewWidth - inset - tall * 0.4 && feet.y < bottom && feet.y - tall > top;
}
/** A boss afield a while and not yet seen: a chevron at the screen's edge points toward it, under its name. */
function bossCue(app: GameAppState): void {
  const w = watches.get(app);
  if (!w || w.arrival || app.ending) return;
  const now = w.now;
  for (const [id, since] of w.afield) {
    const m = app.town.creature(id);
    if (!m || m.health <= 0) {
      w.afield.delete(id);
      continue;
    }
    if (app.town.time - since < bossArrivalRules.cueAfter) continue;
    const at = app.camera.toScreen(project(m.position.x, m.position.y), app.viewWidth, app.viewHeight),
      bob = app.theme.reducedMotion ? 0 : Math.abs(Math.sin(Math.PI * now / 0.6)) * 5;
    pointAtWorld(app as never, at, bossName(app.town, m), bob, (footWindowTop(app as never, app.viewHeight) ?? app.viewHeight) - 6);
    app.context.requestAnimationFrame();
    return;
  }
}
/** The pace of the world's clock under the moment: eased down for half a second, then back. */
export function bossArrivalPace(app: object): number {
  const a = running(app);
  if (!a || a.still) return 1;
  const r = bossArrivalRules,
    t = a.now - a.at,
    down = t < r.slowHold ? ease(t / r.slowIn) : 1 - ease((t - r.slowHold) / (r.slowOut - r.slowHold));
  return 1 - (1 - r.slow) * down;
}
/** Where the follow leans toward the boss, in world pixels from Odin's own aim. */
export function bossArrivalLean(app: GameAppState): Point {
  const a = running(app),
    odin = odinOf(app.town);
  if (!a || a.still || !odin) return { x: 0, y: 0 };
  const r = bossArrivalRules,
    t = a.now - a.at,
    k = ease(t / r.leanIn) * (1 - ease((t - r.leanOut[0]) / (r.leanOut[1] - r.leanOut[0]))),
    from = project(odin.position.x, odin.position.y),
    to = project(a.where.x, a.where.y),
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
/** The boss's name on a strip of paper under the run's card; it takes no press. */
export function bossArrivalHud(app: GameAppState, width: number, height: number): void {
  const a = running(app);
  if (!a) bossCue(app);
  if (!a || app.ending) return;
  const c = app.context,
    r = bossArrivalRules,
    t = a.now - a.at,
    shown = a.still ? 1 : ease((t - r.banner[0]) / (r.banner[1] - r.banner[0])) * (1 - ease((t - (r.end - r.bannerOut)) / r.bannerOut));
  if (shown > 0) {
    const size = Math.min(28, Math.max(18, width / 22)),
      small = Math.round(size * 0.55),
      words = 'Comes',
      w = Math.min(width - 32, Math.max(c.textWidth(a.name, size, true), c.textWidth(words, small, true)) + 64),
      h = Math.round(size * 1.5 + small * 1.7),
      strip = new Rect(Math.round((width - w) / 2), Math.round(Math.max(162, height * 0.18)) + Math.round((1 - shown) * 10), Math.round(w), h);
    c.layer(new Rect(0, 0, width, height), () => {
      tag(c, strip, { cut: 6, lip: 3 });
      c.text(new Rect(strip.x, strip.y + 6, strip.w, size * 1.3), a.name, app.theme.inkDanger, size, true, Align.Center);
      c.text(new Rect(strip.x, strip.y + 6 + size * 1.3, strip.w, small * 1.5), words, app.theme.inkMuted, small, true, Align.Center);
    }, Math.round(255 * shown));
  }
  c.requestAnimationFrame();
}
