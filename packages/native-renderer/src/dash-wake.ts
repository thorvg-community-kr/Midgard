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
  look: 'b' as 'now' | 'a' | 'b' | 'c',
  /** Pixels of cloud size a unit of a puff's scale; the dasher's wake width over this is its scale. */
  unit: 3.4,
  /** The least scale, so a small dasher's cloud still reads about its body. */
  least: 4.2,
  /** A: puffs along a lane at most, the share of the width they stand apart. */
  comet: { most: 5, apart: 1.3 },
  /** B: the share of the width its puffs stand apart (packed into one bank). */
  /** B: the share of the width its puffs stand apart; the share of the way walked (and at least this share of the width)
   * it ends behind the body; seconds standing that end a dash early; most puffs a dash. */
  bank: { apart: 0.45, lag: 0.1, heels: 0.3, stall: 0.12, most: 40 },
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
/** A dash's body for the bank: a creature's id, or a person's with `person`. */
interface Body { body?: number; person?: boolean }
interface Bank {
  d: Dash & { seed: number }; body: number; person: boolean; scale: number; width: number;
  lit: number[]; shade: number[]; back: number;
  /** The body's sampled way: tile points and the screen pixels walked to each. */
  path: { at: Point; walked: number }[];
  /** Screen pixels along its way where the next puff is born, as a count of puffs born. */
  born: number; moved: number; done: boolean;
}
const bankList = new WeakMap<WorldRendererState, Bank[]>();
const banks = (s: WorldRendererState): Bank[] => {
  let list = bankList.get(s);
  if (!list) bankList.set(s, (list = []));
  return list;
};
const dashes = new WeakMap<WorldRendererState, Dash[]>();
const keep = (s: WorldRendererState, now: number) => {
  const list = (dashes.get(s) ?? []).filter((d) => d.end + dashWakeRules.linger > now);
  dashes.set(s, list);
  return list;
};

/** A dash of creature `id` (−1 none) from `from` to `to` over `start`..`end` by a dasher `tall` pixels high. */
export function dashWake(s: WorldRendererState, town: Town, d: Dash & Body & { tall: number; seed: number; scuff?: boolean }): void {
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
function cloudLook(s: WorldRendererState, town: Town, d: Dash & Body & { seed: number }, long: number, width: number, back: number, ground: string): void {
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
    // The bank is laid frame by frame from where the body really is (`updateDashWakes`).
    banks(s).push({ d, body: d.body ?? d.id, person: !!d.person, scale, width, lit, shade, back, path: [{ at: { ...d.from }, walked: 0 }], born: 0, moved: -1, done: false });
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
/** Lays each running bank from the body's presented position this frame: a puff each `bank.apart` of the width it has
 * really walked, laid a little behind it (never past it), born small and growing as it ages, so the back of the bank,
 * the oldest, is the largest; when the body stops, is felled or its dash is over, a last puff where it really stopped. */
export function updateDashWakes(s: WorldRendererState, town: Town): void {
  const list = bankList.get(s);
  if (!list?.length) return;
  const now = town.clock(), r = dashDustRules;
  for (const b of list) {
    // The presented clock runs a little behind the engine's: the body may already be on its way at the dash's start.
    if (b.done || now < b.d.start - 0.1) continue;
    const who = b.person ? town.folk.find((p) => p.id === b.body) : b.body >= 0 ? town.creature?.(b.body) : undefined,
      alive = !!who && who.health > 0, last = b.path.at(-1)!;
    if (alive) {
      const at = { ...who!.position }, q = project(at.x, at.y);
      {
        const p = project(last.at.x, last.at.y), step = Math.hypot(q.x - p.x, q.y - p.y);
        if (step > 0.3) { b.path.push({ at, walked: last.walked + step }); b.moved = now; }
      }
    }
    const walked = b.path.at(-1)?.walked ?? 0, lag = Math.max(r.bank.lag * walked, r.bank.heels * b.width),
      over = !alive || now > b.d.end + 0.15 || (b.moved >= 0 && now - b.moved > r.bank.stall),
      apart = Math.max(b.width, r.least * r.unit) * r.bank.apart, reach = walked - lag;
    while (reach >= b.born * apart && b.born < r.bank.most) {
      puffBank(s, town, b, pointAt(b, b.born * apart), b.born, now);
      trace(b.born * apart, walked, false);
      b.born += 1;
    }
    if (over) {
      b.done = true;
      dashBankEnds.push({ alive, walked, samples: b.path.length, born: b.born, late: now - b.d.end, plan: Math.hypot(b.d.to.x - b.d.from.x, b.d.to.y - b.d.from.y), tiles: b.path.length ? Math.hypot(b.path.at(-1)!.at.x - b.path[0].at.x, b.path.at(-1)!.at.y - b.path[0].at.y) : 0, id: b.body });
      if (dashBankEnds.length > 50) dashBankEnds.shift();
      if (reach > 0 && b.born > 0) {
        const end = pointAt(b, reach);
        puffBank(s, town, b, end, b.born, now);
        trace(reach, walked, true);
        burstAt(s, town, 'dash-cloud-under', { foot: end, seed: b.d.seed + 97, angle: b.back, scale: b.scale * 0.8, dx: 0.4 * b.scale, dy: 0.5 * b.scale, tones: b.shade, change: stopPuff });
        burstAt(s, town, 'dash-cloud', { foot: end, seed: b.d.seed + 97, angle: b.back, scale: b.scale * 0.8, tones: b.lit, change: stopPuff });
      }
    }
  }
  bankList.set(s, list.filter((b) => !b.done));
}
/** For the studies: each bank puff's screen pixels along the way, against the body's at that frame (the last 200). */
export const dashWakeTrace: { puff: number; body: number; stop: boolean }[] = [];
const trace = (puff: number, body: number, stop: boolean) => {
  dashWakeTrace.push({ puff, body, stop });
  if (dashWakeTrace.length > 200) dashWakeTrace.shift();
};
/** For the studies: how each bank ended. */
export const dashBankEnds: { alive: boolean; walked: number; samples: number; born: number; late: number; plan: number; tiles: number; id: number }[] = [];
const stopPuff = { count: 2, life: [0.6, 0.72], spread: 0.9 } as Partial<Recipe>;
/** The tile point `walked` screen pixels along a bank's sampled way. */
function pointAt(b: Bank, walked: number): Point {
  const path = b.path;
  for (let i = 1; i < path.length; i++)
    if (path[i].walked >= walked) {
      const a = path[i - 1], c = path[i], u = (walked - a.walked) / Math.max(1e-6, c.walked - a.walked);
      return { x: a.at.x + (c.at.x - a.at.x) * u, y: a.at.y + (c.at.y - a.at.y) * u };
    }
  return { ...path[0].at };
}
function puffBank(s: WorldRendererState, town: Town, b: Bank, foot: Point, k: number, now: number): void {
  const size = b.scale * (0.85 + 0.3 * hash01(b.d.seed, k, 0xb4)), seed = (b.d.seed * 31 + k * 7919) >>> 0,
    burst = { foot, seed, at: now, angle: b.back, scale: size };
  burstAt(s, town, 'dash-bank-under', { ...burst, dx: 0.3 * size, dy: 0.3 * size, tones: b.shade });
  burstAt(s, town, 'dash-bank', { ...burst, tones: b.lit });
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
