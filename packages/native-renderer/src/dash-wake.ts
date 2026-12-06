// A dash's dust as one streamlined form (the user, 2026-12-06: the skeleton king's charge left "small, small dust
// clouds" densely along its mark): one long wake of the ground's own dust along the way actually dashed, thin where
// the dash began and swelling toward the body, its length growing with the dash and its width with the dasher's size,
// parting and thinning away in flat steps once it arrives. While a dash runs, the dasher's own footfall dust and the
// small clouds of what it wrecks on its lane are folded into the wake (`dashing`, `onDashLane`).
import { project } from '../../engine/src/geometry';
import type { Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { cloudTonesAt } from './footfall-dust';
import { burstAt } from './particles/particle-emitters';
import { hash01 } from '../../engine/src/numeric';
import type { RecipeName } from './particles/particle-recipes';
import type { WorldRendererState } from './world-renderer-state';
import { namedTone } from './particles/particle-tones';
import type { Recipe } from './particles/particle-recipe';

/** A study of the dash's dust (the user, 2026-12-06, of the ribbon: "not good"), chosen by `?dashDust=now|a|b|c`:
 * `now` the ribbon; A a comet of cloud, a big head at the body's heels over a few smaller, lower puffs behind; B one
 * low rolling bank along the lane, its top a row of large swells; C a few separate plumes thrown up and back. */
export const dashDustRules = {
  look: 'now' as 'now' | 'a' | 'b' | 'c',
  /** Pixels of cloud size a unit of a puff's scale; the dasher's wake width over this is its scale. */
  unit: 3.4,
  /** The least scale, so a small dasher's cloud still reads about its body. */
  least: 4.2,
  /** A: puffs along a lane at most, the share of the width they stand apart. */
  comet: { most: 5, apart: 1.3 },
  /** B: the share of the width its puffs stand apart (packed into one bank). */
  bank: { apart: 0.32, most: 40 },
  /** C: plumes along a lane. */
  plumes: [3, 4] as const,
};
if (typeof location !== 'undefined') {
  const v = new URLSearchParams(location.search).get('dashDust');
  if (v === 'now' || v === 'a' || v === 'b' || v === 'c') dashDustRules.look = v;
}

export const dashWakeRules = {
  /** Width in pixels at zoom 1, as a share of the dasher's height, and its least and most. */
  width: 0.55,
  least: 4,
  most: 46,
  /** Under this many tiles a dash leaves no wake (only its bursts). */
  shortest: 0.6,
  /** Dashes kept for the footfall and the lane, seconds past their end. */
  linger: 0.4,
  /** A boss's scuffs: how many gouges, their length as shares of the lane, the lane's half width in tiles at a
   * dasher 80 pixels tall, and a gouge's width as a share of the wake's. */
  scuffs: [3, 4] as const,
  scuffLength: [0.14, 0.3] as const,
  scuffHalf: 0.45,
  scuffWidth: 0.19,
  /** Tiles off a dash's line within which a wrecked thing's small cloud is folded into the wake. */
  lane: 1.2,
};
interface Dash { id: number; from: Point; to: Point; start: number; end: number }
const dashes = new WeakMap<WorldRendererState, Dash[]>();
const keep = (s: WorldRendererState, now: number) => {
  const list = (dashes.get(s) ?? []).filter((d) => d.end + dashWakeRules.linger > now);
  dashes.set(s, list);
  return list;
};

/** A dash of creature `id` (−1 none) from `from` to `to` over `start`..`end` by a dasher `tall` pixels high. */
export function dashWake(s: WorldRendererState, town: Town, d: Dash & { tall: number; seed: number; scuff?: boolean }): void {
  keep(s, town.clock()).push({ id: d.id, from: d.from, to: d.to, start: d.start, end: d.end });
  if (s.reducedMotion || Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) < dashWakeRules.shortest) return;
  const a = project(d.from.x, d.from.y), b = project(d.to.x, d.to.y),
    r = dashWakeRules,
    width = Math.max(r.least, Math.min(r.most, d.tall * r.width)),
    ground = cloudTonesAt(s, town, { x: (d.from.x + d.to.x) / 2, y: (d.from.y + d.to.y) / 2 })[0];
  if (dashDustRules.look !== 'now') {
    cloudLook(s, town, d, Math.hypot(b.x - a.x, b.y - a.y), width, Math.atan2(a.y - b.y, a.x - b.x), ground);
    if (d.scuff) scuffs(s, town, d, ground);
    return;
  }
  burstAt(s, town, `dash-wake-${ground}` as RecipeName, {
    foot: d.from, visibleFrom: { x: (d.from.x + d.to.x) / 2, y: (d.from.y + d.to.y) / 2 }, seed: d.seed, at: d.start,
    flight: { x: a.x, y: a.y, vx: b.x - a.x, vy: b.y - a.y, arc: Math.max(0.05, d.end - d.start) },
    change: { size: width, life: d.end - d.start + 0.8 },
  });
  if (d.scuff) scuffs(s, town, d, ground);
}
const lerp = (d: Dash, u: number): Point => ({ x: d.from.x + (d.to.x - d.from.x) * u, y: d.from.y + (d.to.y - d.from.y) * u });
/** The study looks A, B and C: puffs of the ground's dust born as the body passes each point of its lane. */
function cloudLook(s: WorldRendererState, town: Town, d: Dash & { seed: number }, long: number, width: number, back: number, ground: string): void {
  const r = dashDustRules, scale = Math.max(r.least, width / r.unit), lit = [namedTone(ground)], shade = [namedTone(`${ground}.shade`)],
    when = (u: number) => d.start + (d.end - d.start) * u,
    puff = (name: RecipeName, under: RecipeName, u: number, k: number, size: number, extra: Partial<Recipe> = {}, angle = back) => {
      const seed = (d.seed * 31 + k * 7919) >>> 0, foot = lerp(d, u), at = when(u),
        burst = { foot, seed, at, angle, scale: size, dx: Math.cos(back) * 0.25 * width, dy: Math.sin(back) * 0.12 * width };
      burstAt(s, town, under, { ...burst, dx: burst.dx + 0.6 * size, dy: burst.dy + 0.9 * size, tones: shade, change: extra });
      burstAt(s, town, name, { ...burst, tones: lit, change: extra });
    };
  if (r.look === 'a') {
    // A comet: a few puffs along the lane, each larger than the last, and a big head where it stops.
    const n = Math.max(1, Math.min(r.comet.most, Math.round(long / (width * r.comet.apart))));
    for (let k = 0; k < n; k++) {
      const u = n === 1 ? 0 : k / n, grow = 0.35 + 0.6 * u;
      puff('dash-cloud', 'dash-cloud-under', u, k, scale * grow, { count: 2, life: [0.3 + 0.3 * u, 0.36 + 0.34 * u] });
    }
    puff('dash-cloud', 'dash-cloud-under', 1, 99, scale * 1.05, { count: 3, life: [0.65, 0.8], spread: 1.1 });
  } else if (r.look === 'b') {
    // A bank: puffs packed along the lane, low at its start and tallest at the body, all thinning away together.
    const n = Math.max(3, Math.min(r.bank.most, Math.round(long / (width * r.bank.apart)))), gone = d.end + 0.55;
    for (let k = 0; k <= n; k++) {
      const u = k / n, size = scale * (0.3 + 0.7 * Math.pow(u, 0.7)) * (0.85 + 0.3 * hash01(d.seed, k, 0xb4)),
        life = Math.max(0.3, gone - when(u));
      puff('dash-bank', 'dash-bank-under', u, k, size, { life: [life, life + 0.08] });
    }
    puff('dash-cloud', 'dash-cloud-under', 1, 99, scale * 0.95, { count: 2, life: [0.6, 0.72], spread: 0.9 });
  } else {
    // Plumes: three or four flung up and back, the largest at the launch and the stop.
    const n = r.plumes[0] + Math.floor(hash01(d.seed, 0, 0xc1) * (r.plumes[1] - r.plumes[0] + 1)),
      up = Math.atan2(Math.sin(back) * 0.55 - 1, Math.cos(back) * 0.9);
    for (let k = 0; k < n; k++) {
      const end = k === 0 || k === n - 1,
        u = k === 0 ? 0.04 : k === n - 1 ? 1 : (k + (hash01(d.seed, k, 0xc2) - 0.5) * 0.6) / (n - 1);
      puff('dash-plume', 'dash-plume-under', u, k, scale * (end ? 0.62 : 0.45), end && k === n - 1 ? { count: 5, spread: 0.5 } : {}, up);
    }
  }
}
/** A few patches of bare earth scraped along a boss's lane, staggered along it and across it, each laid once the body has
 * passed its far end, lying a few seconds. */
function scuffs(s: WorldRendererState, town: Town, d: Dash & { tall: number; seed: number }, ground: string): void {
  const r = dashWakeRules, vx = d.to.x - d.from.x, vy = d.to.y - d.from.y, length = Math.hypot(vx, vy),
    ux = vx / length, uy = vy / length, scale = Math.max(0.6, Math.min(1.6, d.tall / 80)),
    n = r.scuffs[0] + Math.floor(hash01(d.seed, 0, 0x5c0f) * (r.scuffs[1] - r.scuffs[0] + 1)),
    wide = Math.max(r.least, Math.min(r.most, d.tall * r.width)) * r.scuffWidth;
  for (let i = 0; i < n; i++) {
    const h = (k: number) => hash01(d.seed, i, k, 0x5c0f),
      share = r.scuffLength[0] + (r.scuffLength[1] - r.scuffLength[0]) * h(1),
      begin = Math.min(1 - share, (i + 0.15 + 0.7 * h(2)) / n * (1 - share) * 1.15),
      lane = (i % 2 ? 1 : -1) * (0.25 + 0.75 * h(3)),
      side = lane * r.scuffHalf * scale,
      p0 = { x: d.from.x + vx * begin - uy * side, y: d.from.y + vy * begin + ux * side },
      p1 = { x: p0.x + vx * share, y: p0.y + vy * share },
      a = project(p0.x, p0.y), b = project(p1.x, p1.y), long = Math.hypot(b.x - a.x, b.y - a.y),
      width = wide * (0.8 + 0.4 * h(4));
    burstAt(s, town, `dash-scuff-${ground}` as RecipeName, {
      foot: { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }, seed: d.seed + i * 13,
      at: d.start + (d.end - d.start) * Math.min(1, begin + share + 0.08), angle: Math.atan2(b.y - a.y, b.x - a.x),
      change: { size: long, aspect: Math.min(0.6, width / Math.max(1, long)) },
    });
  }
}
/** True while creature `id` dashes (its footfall dust is the wake's). */
export function dashing(s: WorldRendererState, id: number, now: number): boolean {
  return (dashes.get(s) ?? []).some((d) => d.id === id && now >= d.start - 0.05 && now <= d.end + 0.1);
}
/** True when `at` lies on the lane of a dash running about `when` (a wrecked thing's dust is the wake's). */
export function onDashLane(s: WorldRendererState, at: Point, when: number): boolean {
  return (dashes.get(s) ?? []).some((d) => {
    if (when < d.start - 0.2 || when > d.end + dashWakeRules.linger) return false;
    const vx = d.to.x - d.from.x, vy = d.to.y - d.from.y, l2 = vx * vx + vy * vy || 1,
      u = Math.max(0, Math.min(1, ((at.x - d.from.x) * vx + (at.y - d.from.y) * vy) / l2));
    return Math.hypot(at.x - d.from.x - vx * u, at.y - d.from.y - vy * u) <= dashWakeRules.lane;
  });
}
