// Dust where feet meet the ground (the user, 2026-11-30: "For example, dust when the units move."): at a footfall of
// the walk and the run a little of the ground under the foot is kicked back from the way the unit goes, and a clearer
// kick when it sets off, stops hard or turns sharply. Tree children, Odin and monsters alike, each from its own gait.
// What is kicked is the ground's: pale dust on dry ground and roads, a little snow on frost or under snow, a fleck of
// ash on ash, a small splash on wet ground, nothing on water. The crowd's cheapest effect: ambient priority, a cap of
// its own, nothing out of view, one footfall in several by `hash01` in a crowd view, none with reduced motion. In snow
// every footfall of everyone also leaves a print (`snow-trails.ts`), whatever else meets the ground (a load put down,
// a boss's landing) kicks the same ground's dust (`groundThump`), and a birth or a merge puffs a small cloud of it
// (`smallCloud`).
import { coverClimate, isAsh } from './ash-lies';
import { project, tileHalfHeight, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { walkSpeed } from '../../engine/src/walk-paths';
import { Terrain, isWater } from '../../engine/src/world-types';
import { burstAt } from './particles/particle-emitters';
import { pressPrint } from './snow-trails';
import { particleBudget } from './particles/particle-budget';
import { namedTone } from './particles/particle-tones';
import { sharedRecipeChange } from './particles/particle-motion';
import { runDust, type RunGround } from './run-dust';
import type { WorldRendererState } from './world-renderer-state';

const kickDust = sharedRecipeChange({ count: 2, scatter: [1.6, 0.5] });
const runningDust = sharedRecipeChange({ count: 2, scatter: [1.2, 0.4] });
export const footfallRules = {
  /** The share of footfalls that kick dust, walking and running; Odin's every one. */
  walk: 0.3,
  // Every running footfall kicks (the user, 2026-12-02: "make more dust clouds when the units run").
  run: 1,
  /** More drawn walkers than this is a crowd: under the wide zoom it keeps `wideKeep` of that share, else `crowdKeep`. */
  crowd: 40,
  wideKeep: 0.25,
  crowdKeep: 0.6,
  /** A turn this sharp (radians of screen heading) while moving kicks clearly; so does setting off or a hard stop. */
  turn: 1.6,
  /** Seconds a unit must have been moving for its stop to kick. */
  stopAfter: 0.3,
  /** Seconds over which a walker's way is smoothed, the pace (pixels a second) under which it has none, the pace of an
   * ordinary run (any walker's: its size scales the cloud on its own), and how far a cloud shrinks or grows by its pace; a walking step's cloud beside a run's. */
  settle: 0.12,
  moving: 6,
  pace: 46,
  paceLeast: 0.3,
  paceMost: 1.45,
  walkCloud: 0.55,
  /** Seconds a run must have lasted before it raises a run's dust. */
  runAfter: 0.3,
  /** Pixels behind the planted foot (times the walker's size) the dust is kicked up. */
  behind: 2.4,
  /** Wet ground from this share of the rain on splashes instead of raising dust. */
  wet: 0.35,
  /** Pixels a print lies to either side of the way, by the foot (times the walker's size). */
  stride: 0.9,
  /** Most thumps of something meeting the ground in one frame: a band dropping its loads to fight is a few, not all. */
  thumps: 6,
};
/** What a foot kicks up from a ground. */
export enum Footing {
  None,
  Dust,
  Road,
  Snow,
  Ash,
  Splash,
}
/** The ground under a foot, as far as its dust goes. */
export function footingAt(s: WorldRendererState, town: Town, at: Point): Footing {
  const map = town.map(),
    x = Math.floor(at.x),
    y = Math.floor(at.y);
  if (!map.inside(x, y)) return Footing.None;
  const terrain = map.at(x, y).terrain;
  if (isWater(terrain) || terrain === Terrain.Lava || terrain === Terrain.Ice) return Footing.None;
  // Lying snow before the wet: a snowfall wets the ground's look too, and it hid every print while it snowed.
  const cover = coverClimate(town);
  if (cover.snow > 0.3 && isAsh(cover)) return Footing.Ash;
  if (terrain === Terrain.Frost || cover.snow > 0.3) return Footing.Snow;
  if (s.shownWet >= footfallRules.wet) return Footing.Splash;
  if (terrain === Terrain.Ash) return Footing.Ash;
  return town.grid.speedAt(at) >= walkSpeed.road ? Footing.Road : Footing.Dust;
}
/** A walker's footfalls as last seen: how many, whether it moved, its heading and where it stood. */
export interface Tread {
  steps: number;
  walking: boolean;
  since: number;
  x: number;
  y: number;
  heading: number;
  /** Its way over the screen of late (pixels a second, smoothed) and when it was last seen: dust goes by these. */
  vx?: number;
  vy?: number;
  at?: number;
  /** Whether it was running last frame, so the end of a run skids. */
  sprint?: boolean;
}
const treads = new WeakMap<object, Tread>();
export const treadOf = (key: object): Tread => {
  let tread = treads.get(key);
  if (!tread) treads.set(key, (tread = { steps: 0, walking: false, since: 0, x: NaN, y: NaN, heading: NaN }));
  return tread;
};
export interface Footfall {
  /** Who: its id seeds the choice of footfalls; Odin's are all kept. */
  id: number;
  odin?: boolean;
  foot: Point;
  /** Footfalls so far (any count that grows by one a footfall), and whether it moves now and runs. */
  steps: number;
  walking: boolean;
  running: boolean;
  /** Running in earnest (a tree child to a fight, a raider rushing in): a run's cloud and wisps (`run-dust.ts`). */
  sprint?: boolean;
  /** The material of a sprint's wisps (a raider's family); the ground's otherwise. */
  wisp?: string;
  /** Its size against a tree child's, and where the planted foot is, in pixels from `foot`. */
  size: number;
  dx?: number;
  dy?: number;
  /** The clock now, in seconds. */
  now: number;
}
/** Walkers drawn this frame, counted by the caller, which decides a crowd. */
const keepOf = (s: WorldRendererState, walkers: number): number =>
  walkers <= footfallRules.crowd ? 1 : s.view.zoom < particleBudget.wide ? footfallRules.wideKeep : footfallRules.crowdKeep;

/** Notes a walker's frame and kicks its dust: one footfall at most a frame, and a clearer kick at a start, hard stop or turn. */
export function footfall(s: WorldRendererState, town: Town, key: object, f: Footfall, walkers: number): void {
  const tread = treadOf(key),
    at = project(f.foot.x, f.foot.y),
    // One frame's step is noisy (a shove, a step round a neighbour): the way it goes is its smoothed velocity's.
    dt = tread.at === undefined ? 0 : f.now - tread.at,
    fresh = dt > 0 && dt < 0.25 && tread.x === tread.x,
    blend = fresh ? Math.min(1, dt / footfallRules.settle) : 1,
    vx = fresh ? (tread.vx ?? 0) + ((at.x - tread.x) / dt - (tread.vx ?? 0)) * blend : 0,
    vy = fresh ? (tread.vy ?? 0) + ((at.y - tread.y) / dt - (tread.vy ?? 0)) * blend : 0,
    pace = Math.hypot(vx, vy),
    heading = pace > footfallRules.moving ? Math.atan2(vy, vx) : tread.heading,
    // Faster feet raise more: a cloud's size by its pace against an ordinary run's, the same for every walker (a giant's
    // size already scales its cloud; dividing its pace by its size too made a giant's walk raise a child's dust).
    quick = Math.max(footfallRules.paceLeast, Math.min(footfallRules.paceMost, pace / footfallRules.pace)),
    stepped = f.steps !== tread.steps && f.walking,
    started = f.walking && !tread.walking,
    stopped = !f.walking && tread.walking && f.now - tread.since >= footfallRules.stopAfter,
    turn = f.walking && tread.walking && heading === heading && tread.heading === tread.heading ? Math.abs(Math.atan2(Math.sin(heading - tread.heading), Math.cos(heading - tread.heading))) : 0,
    turned = turn >= footfallRules.turn,
    // A run is one kept up a moment: a fighter shuffling at its foe or shoved by a blow raises no run's dust.
    sprint = !!f.sprint && f.walking && !started && f.now - tread.since >= footfallRules.runAfter,
    began = sprint && !tread.sprint,
    skid = !sprint && !!tread.sprint;
  tread.sprint = sprint;
  if (started) tread.since = f.now;
  tread.steps = f.steps;
  tread.walking = f.walking;
  tread.x = at.x;
  tread.y = at.y;
  tread.vx = vx;
  tread.vy = vy;
  tread.at = f.now;
  if (heading === heading) tread.heading = heading;
  if (s.reducedMotion || !(stepped || started || stopped || turned || skid || began)) return;
  if (stepped) snowPrint(s, town, f, tread.heading);
  if (sprint || skid) {
    const ground = runGround(footingAt(s, town, f.foot));
    if (!ground) return;
    // Kicked back onto the ground it has left, a skid's too: nothing is thrown in front of the one stopping.
    const back = (tread.heading === tread.heading ? tread.heading : 0) + Math.PI;
    runDust(s, town, { id: f.id, foot: f.foot, dx: f.dx ?? 0, dy: f.dy ?? 0, back, size: (f.wisp ? Math.max(1.2, f.size) : f.size) * quick, ground, kick: began || turned, trail: !skid && !f.wisp, steps: f.steps }, walkers);
    return;
  }
  const kick = started || stopped || turned,
    share = (f.odin ? 1 : f.running ? footfallRules.run : footfallRules.walk) * keepOf(s, walkers),
    seed = (hash01(town.map().seed(), f.id, f.steps, kick ? 0x4b1c : 0x57e9) * 4294967295) >>> 0;
  if (!kick && !f.odin && hash01(seed, f.id, 0xf00) >= share) return;
  if (kick && !f.odin && hash01(seed, f.id, 0xf01) >= Math.min(1, share * 2)) return;
  const footing = footingAt(s, town, f.foot);
  if (footing === Footing.None) return;
  // An ordinary walking step raises the run's cloud too, smaller (the user, 2026-12-05).
  const ground = runGround(footing);
  if (!kick && ground && ground !== 'water') {
    runDust(s, town, { id: f.id, foot: f.foot, dx: f.dx ?? 0, dy: f.dy ?? 0, back: (tread.heading === tread.heading ? tread.heading : 0) + Math.PI, size: f.size * footfallRules.walkCloud * quick, ground, kick: false, trail: false, steps: f.steps }, walkers);
    return;
  }
  // Kicked back from the way it goes, a stop's too.
  const back = (tread.heading === tread.heading ? tread.heading : 0) + Math.PI,
    size = f.size * (kick ? 1.4 : f.running ? 1.35 : 1),
    // Behind the foot along the way it threw, so the figure over it does not hide it.
    behind = footfallRules.behind * f.size,
    burst = { foot: f.foot, dx: (f.dx ?? 0) + Math.cos(back) * behind, dy: (f.dy ?? 0) + Math.sin(back) * behind * 0.5, seed, angle: back };
  switch (footing) {
    case Footing.Dust:
    case Footing.Road: {
      const tone = footing === Footing.Road ? 'sand' : 'bone';
      burstAt(s, town, 'step-dust', {
        ...burst,
        scale: size * (footing === Footing.Road ? 1.15 : 1),
        tones: [namedTone(`${tone}.shade@165`)],
        toneB: namedTone(`${tone}@195`),
        change: kick ? kickDust : f.running ? runningDust : undefined,
      });
      break;
    }
    case Footing.Snow:
    case Footing.Ash:
    case Footing.Splash: {
      const tone = footing === Footing.Snow ? 'snow' : footing === Footing.Ash ? 'ash' : 'water';
      burstAt(s, town, 'step-fleck', {
        ...burst,
        angle: -Math.PI / 2 + (Math.cos(back) < 0 ? -0.5 : 0.5),
        scale: size,
        tones: [namedTone(tone), namedTone(`${tone}.shade`)],
        change: footing === Footing.Ash ? { shape: 'fleck', count: kick ? 2 : 1 } : kick ? { count: 3 } : undefined,
      });
    }
  }
}
const runGround = (footing: Footing): RunGround | null =>
  footing === Footing.None ? null : footing === Footing.Snow ? 'snow' : footing === Footing.Ash ? 'ash' : footing === Footing.Splash ? 'water' : footing === Footing.Road ? 'sand' : 'bone';
/** Prints are left in lying snow and in Muspell's lying ash. */
const printsAt = (s: WorldRendererState, town: Town, at: Point): boolean => {
  const footing = footingAt(s, town, at);
  return footing === Footing.Snow || (footing === Footing.Ash && isAsh(coverClimate(town)));
};
/** A print of the planted foot in snow, every footfall's, pointing the way it goes, to the side of the way by the foot. */
function snowPrint(s: WorldRendererState, town: Town, f: Footfall, heading: number): void {
  if (heading !== heading || !printsAt(s, town, f.foot)) return;
  const foot = f.steps % 2 ? 1 : -1,
    side = foot * footfallRules.stride * f.size;
  pressPrint(s, town, f.foot, (f.dx ?? 0) - Math.sin(heading) * side, (f.dy ?? 0) + Math.cos(heading) * side * 0.5, heading, foot, f.size, f.id, f.steps);
}
/** Thumps already given this frame, by the frame's clock. */
const thumped = new WeakMap<WorldRendererState, { at: number; n: number }>();
/**
 * Something meets the ground at `foot` at clock time `at` (a load put down, a boss's strike landing): a low
 * kick of the ground's own dust out to both sides, or a few flecks of snow, ash or water. At most `thumps` a frame;
 * none with reduced motion. `size` is against a tree child's footfall; `apart` is pixels from the foot each kick
 * starts at (wider for a load, so that it shows on either side of it).
 */
export function groundThump(s: WorldRendererState, town: Town, foot: Point, seed: number, at: number, size = 1, apart = 2.5): void {
  if (s.reducedMotion) return;
  const now = town.clock();
  let count = thumped.get(s);
  if (!count || count.at !== now) thumped.set(s, (count = { at: now, n: 0 }));
  if (count.n >= footfallRules.thumps) return;
  const footing = footingAt(s, town, foot);
  if (footing === Footing.None) return;
  ++count.n;
  if (footing === Footing.Dust || footing === Footing.Road) {
    const tone = footing === Footing.Road ? 'sand' : 'bone';
    burstAt(s, town, 'land-kick', {
      foot, seed, at, scale: size, angle: (hash01(seed, 0x7a1, 0) - 0.5) * 0.3, tones: [namedTone(`${tone}.shade@175`)], toneB: namedTone(`${tone}@205`),
      change: apart === 2.5 ? undefined : { offset: apart / size },
    });
    return;
  }
  const tone = footing === Footing.Snow ? 'snow' : footing === Footing.Ash ? 'ash' : 'water';
  burstAt(s, town, 'step-fleck', {
    foot, seed, at, scale: size, angle: -Math.PI / 2,
    tones: [namedTone(tone), namedTone(`${tone}.shade`)],
    change: { count: 3, spread: 2.2, ...(footing === Footing.Ash ? { shape: 'fleck' as const } : {}) },
  });
}
/** The two tones of the dust a ground raises in a cloud: bone on dry ground, sand on a road, snow, ash. */
export function cloudTonesAt(s: WorldRendererState, town: Town, at: Point): [string, string] {
  const footing = footingAt(s, town, at),
    tone = footing === Footing.Snow ? 'snow' : footing === Footing.Ash ? 'ash' : footing === Footing.Road ? 'sand' : 'bone';
  return [tone, `${tone}.shade`];
}
export const smallCloudRules = {
  /** Pixels (times its size) its puffs stand apart across the ground, and up to how high each is lifted, unevenly. */
  across: 5.5,
  rise: 2.5,
  /** Seconds within which they are born, one after another. */
  stagger: 0.06,
  /** Small clouds begun within `window` seconds of the clock: at most `most`, `crowdMost` in a crowd view. */
  window: 0.5,
  most: 6,
  crowdMost: 2,
  /** Rows of the ground it is sorted behind its foot, so the newborn or merged one standing in it is drawn over it. */
  behind: 1,
};
const smallClouds = new WeakMap<WorldRendererState, number[]>();
/**
 * A small cloud of the ground's own dust at a tree child's feet (a birth out of a tree, a merge standing up): `count`
 * uneven two-tone puffs about `foot`, lit over shade, billowing a little and thinning on threes, sorted with the world
 * like a finished building's cloud but a row behind its foot, so the one standing in it and whoever stands in front
 * are drawn over it. Rationed (false when it was left
 * out); none with reduced motion.
 */
export function smallCloud(s: WorldRendererState, town: Town, foot: Point, seed: number, at: number, count = 3, size = 1): boolean {
  if (s.reducedMotion || footingAt(s, town, foot) === Footing.None) return false;
  const now = town.clock(),
    r = smallCloudRules,
    begun = (smallClouds.get(s) ?? []).filter((t) => t > now - r.window && t <= now + r.window),
    crowd = s.sprouts.size + s.beasts.size > 120 && s.view.zoom < 4;
  smallClouds.set(s, begun);
  if (begun.length >= (crowd ? r.crowdMost : r.most)) return false;
  begun.push(at);
  const [lit, shade] = cloudTonesAt(s, town, foot),
    n = crowd ? Math.min(2, count) : count,
    back = { x: foot.x - r.behind / 2, y: foot.y - r.behind / 2 };
  for (let k = 0; k < n; ++k) {
    const u = (salt: number) => hash01(seed, k, salt),
      across = ((k + 0.5) / n - 0.5) * 2 * r.across * size + (u(1) - 0.5) * 1.6,
      burst = {
        foot: back, dx: across, dy: r.behind * tileHalfHeight + (u(2) - 0.5) * 1.5, lift: 0.5 + r.rise * size * u(3), seed: (seed + k * 7919) >>> 0,
        at: at + r.stagger * u(4), scale: size, angle: -Math.PI / 2 + across * 0.03,
      };
    burstAt(s, town, 'small-cloud-under', { ...burst, dx: burst.dx + 1, dy: burst.dy + 1, tones: [namedTone(`${shade}@230`)] });
    burstAt(s, town, 'small-cloud', { ...burst, tones: [namedTone(`${lit}@230`)] });
  }
  return true;
}
