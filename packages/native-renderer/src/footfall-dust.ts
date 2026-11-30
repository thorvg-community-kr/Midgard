// Dust where feet meet the ground (the user, 2026-11-30: "For example, dust when the units move."): at a footfall of
// the walk and the run a little of the ground under the foot is kicked back from the way the unit goes, and a clearer
// kick when it sets off, stops hard or turns sharply. Tree children, Odin and monsters alike, each from its own gait.
// What is kicked is the ground's: pale dust on dry ground and roads, a little snow on frost or under snow, a fleck of
// ash on ash, a small splash on wet ground, nothing on water. The crowd's cheapest effect: ambient priority, a cap of
// its own, nothing out of view, one footfall in several by `hash01` in a crowd view, none with reduced motion.
import { project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { walkSpeed } from '../../engine/src/walk-paths';
import { Terrain, isWater } from '../../engine/src/world-types';
import { burstAt } from './particles/particle-emitters';
import { particleBudget } from './particles/particle-budget';
import { namedTone } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';

export const footfallRules = {
  /** The share of footfalls that kick dust, walking and running; Odin's every one. */
  walk: 0.3,
  run: 0.5,
  /** More drawn walkers than this is a crowd: under the wide zoom it keeps `wideKeep` of that share, else `crowdKeep`. */
  crowd: 40,
  wideKeep: 0.25,
  crowdKeep: 0.6,
  /** A turn this sharp (radians of screen heading) while moving kicks clearly; so does setting off or a hard stop. */
  turn: 1.6,
  /** Seconds a unit must have been moving for its stop to kick. */
  stopAfter: 0.3,
  /** Pixels behind the planted foot (times the walker's size) the dust is kicked up. */
  behind: 2.4,
  /** Wet ground from this share of the rain on splashes instead of raising dust. */
  wet: 0.35,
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
  if (s.shownWet >= footfallRules.wet) return Footing.Splash;
  if (terrain === Terrain.Frost || town.climate().snow > 0.3) return Footing.Snow;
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
    moved = tread.x === tread.x ? Math.hypot(at.x - tread.x, at.y - tread.y) : 0,
    heading = moved > 0.4 ? Math.atan2(at.y - tread.y, at.x - tread.x) : tread.heading,
    stepped = f.steps !== tread.steps && f.walking,
    started = f.walking && !tread.walking,
    stopped = !f.walking && tread.walking && f.now - tread.since >= footfallRules.stopAfter,
    turn = f.walking && tread.walking && heading === heading && tread.heading === tread.heading ? Math.abs(Math.atan2(Math.sin(heading - tread.heading), Math.cos(heading - tread.heading))) : 0,
    turned = turn >= footfallRules.turn;
  if (started) tread.since = f.now;
  tread.steps = f.steps;
  tread.walking = f.walking;
  tread.x = at.x;
  tread.y = at.y;
  if (heading === heading) tread.heading = heading;
  if (s.reducedMotion || !(stepped || started || stopped || turned)) return;
  const kick = started || stopped || turned,
    share = (f.odin ? 1 : f.running ? footfallRules.run : footfallRules.walk) * keepOf(s, walkers),
    seed = (hash01(town.map().seed(), f.id, f.steps, kick ? 0x4b1c : 0x57e9) * 4294967295) >>> 0;
  if (!kick && !f.odin && hash01(seed, f.id, 0xf00) >= share) return;
  if (kick && !f.odin && hash01(seed, f.id, 0xf01) >= Math.min(1, share * 2)) return;
  const footing = footingAt(s, town, f.foot);
  if (footing === Footing.None) return;
  // Kicked back from the way it goes; a stop throws forward.
  const back = (tread.heading === tread.heading ? tread.heading : 0) + (stopped ? 0 : Math.PI),
    size = f.size * (kick ? 1.4 : f.running ? 1.15 : 1),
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
        change: kick ? { count: 2, scatter: [1.6, 0.5] } : undefined,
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
