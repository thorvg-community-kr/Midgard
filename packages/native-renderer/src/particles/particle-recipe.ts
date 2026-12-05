// What a recipe is: one named row of numbers that says how a kind of particle is born, moves, changes and ends.
// The table of rows is `particle-recipes.ts`; nothing here draws.
import type { ShapeName } from './particle-shapes';
import type { TrailName } from './trail-ribbon';

/** Which four tiers of the world a particle is drawn in (`combat-depth.ts`). */
export enum ParticleTier {
  /** Flat on the earth under every unit. */
  Ground,
  /** Sorted with the world by the row of ground it was born over: in front of every figure of that row. */
  Standing,
  /** Over everything in the world. */
  Overhead,
}
/** What is kept when the budget is full: higher first. Near Odin a particle counts one higher. */
export enum Priority {
  Ambient,
  Work,
  Crowd,
  Blow,
  Moment,
  Odin,
}
/**
 * How a particle moves.
 * - `ease`: `speed` is the whole way it travels over its life, run along `travel`; `gravity` is a further drop
 *   that grows with the square of its age (the look of the effects before the particles).
 * - `ballistic`: `speed` is pixels a second, slowed by `drag`, pulled down by `gravity`; it can meet the ground.
 * - `flutter`: a leaf: curls down toward its ground, `speed` the way the wind carries it.
 */
export type Motion = 'ease' | 'ballistic' | 'flutter';
/**
 * How the way is run in `ease`: with a little pull back first, easing out, at one pace, or `magnet`: it lifts `lift`
 * pixels where it is, hangs a beat, then is pulled along its way faster and faster (`magnetTravel`).
 */
export type Travel = 'pull' | 'out' | 'linear' | 'magnet';
/**
 * How its size runs over its life (times `size`):
 * - `pop`: a small anticipation, an early overshooting peak, then down to `end`; it leaves by shrinking.
 * - `shrink`: whole until six tenths, then down to a quarter.
 * - `emerge`: grows from its anchor, stays whole, then sinks to that anchor.
 * - `steady`: whole all its life.
 * - `swell`: grows from `start` to `end` (smoke), leaving by its tones.
 * - `blink`: comes and goes quickly at both ends (a leaf, an ember).
 * - `magnet`: swells a little as it lifts, holds as it hangs, and shrinks away as it is pulled in.
 */
export type SizeCurve = 'pop' | 'shrink' | 'steady' | 'swell' | 'blink' | 'magnet' | 'emerge';
/**
 * How it is turned: `spin` from the way it flies by its own angle and spin, `fixed` by its own angle and spin
 * alone (a rock that leans but stands), along its velocity (a streak), or upright.
 */
export type Align = 'spin' | 'fixed' | 'velocity' | 'upright';
export type Range = number | readonly [number, number];

export interface Recipe {
  shape: ShapeName;
  /** Other shapes taken in turn by index, so one burst holds several cuts. */
  shapes?: readonly ShapeName[];
  /** How many a burst makes, and how many it keeps when the pool is more than half full. */
  count: number;
  lean?: number;
  life: Range;
  motion: Motion;
  travel?: Travel;
  /** Its way (or speed, see `Motion`) and the spread of directions about the burst's angle, in radians. */
  speed: Range;
  spread: number;
  /** The burst's angle when the caller gives none (screen radians, 0 to the right, down positive). */
  direction?: number;
  /** Its way up and down is this share of its way across (the ground's slant). */
  squash?: number;
  /** How far from the burst's point it starts, along its own direction, and a scatter over an ellipse. */
  offset?: number;
  scatter?: readonly [number, number];
  gravity?: number;
  drag?: number;
  /** Meeting the ground at the burst's foot: it stops there (`land`) or hops once and stops (`bounce`). */
  ground?: 'land' | 'bounce';
  /**
   * A side-to-side sway: pixels, its rate in radians over its life, and 1 when it grows from nothing with its age
   * (a wisp of smoke that leans out as it rises); `wind` pixels it drifts at full wind.
   */
  sway?: readonly [number, number] | readonly [number, number, number];
  wind?: number;
  /** Start angle (added to its direction for `spin`), and spin in radians over its life. */
  angle?: Range;
  spin?: Range;
  align?: Align;
  /** Size in pixels (or the shape's own units times this), and its curve. */
  size: Range;
  sizeCurve: SizeCurve;
  /** For `pop` and `swell`: the share of its size at its end; for `swell`, `start` at its birth. */
  end?: number;
  start?: number;
  /** Its height is this share of its width (a squashed puff, a thin streak); `thin` toward this share by its end. */
  aspect?: number;
  thin?: number;
  /** A streak is stretched along its velocity by this many pixels a pixel a second. */
  stretch?: number;
  /**
   * Its tones, named (`fire`, `fire.shade`, `fx.ochre`, `name@alpha`): with `steps`, it passes through them over
   * its life (a step starts at each share of life given); else each particle takes the next in turn.
   */
  tones: readonly string[];
  steps?: readonly number[];
  /** The tone of the second layer of a two-layer shape. */
  toneB?: string;
  /** Its own delay, and the delay added for each next particle of a burst. */
  delay?: Range;
  stagger?: number;
  /** Its pose is held for this many frames of sixty a second at a time: stepped timing. */
  held?: number;
  /** Back to front within a band: 0 dark masses under, 1 the body, 2 accents on top. */
  layer?: number;
  tier: ParticleTier;
  /** Follow a living person in their current depth row, or steer a linear flight's end toward them. */
  attachment?: 'body' | 'flightEnd';
  /** Motion with a separate still cue or no gameplay information. */
  skipWithReducedMotion?: true;
  priority: Priority;
  /** Most of this recipe alive at once. */
  cap: number;
  /** At night it pales toward its lightest tone so it still reads (the combat look). */
  pales?: boolean;
  /**
   * How it leaves at the end of its life, as well as by its size: `shrink` (the last quarter shrinks it away),
   * `alpha` (the last quarter thins in three flat steps), `wisp` (thins in at its birth and out over its last
   * half, in flat steps), or `none`.
   */
  fade?: 'shrink' | 'alpha' | 'wisp' | 'none';
  /** For `magnet`: pixels it lifts before it is pulled. */
  lift?: number;
  /** Pixels it is carried up (negative) or down at once, beside its way: a chip thrown up off a blow. */
  rise?: number;
  /** Pixels it leans downwind by its end, with no wind (`drift`) and at full wind (`wind`), growing as its age squared. */
  drift?: number;
  /** For `ballistic` and `ease`: its directions are spread evenly round the burst instead of at random. */
  even?: boolean;
  /** Tones of the third and later layers of a shape, after `tone` and `toneB`: fixed, never handed over. */
  layerTones?: readonly string[];
  /** Its long side is never drawn shorter than this many screen pixels, whatever the zoom (a hit seen from afar). */
  least?: number;
  /** A shot: drawn over everything while its arc carries it higher than a tree child's head and a half. */
  lofted?: boolean;
  /** It does not move: its drawing changes only as it thins away (a mark on the ground). */
  still?: boolean;
  /** At its cap the oldest of it gives way to a new one, instead of the new one being dropped. */
  replace?: boolean;
  /**
   * A trail it draws (`trail-ribbon.ts`), as one flat ribbon in `tone` with a lighter companion in `light`, along:
   * - `flight`: its own flight (an `ease` shot with an arc), from `span[0]` to `span[1]` of the flight behind its head;
   * - `landed`: the last `span[0]` of a flight that has ended (a sub-emitted break), its age running the break;
   * - `arc`: an arc on the ground's slant about its point, radii `vx` and `arc`, from `angle` turning `vy`;
   * - `line`: from its point along `vx`, `vy`;
   * - `ring`: a quarter of a ground ring about its point, its radius growing from a quarter of `size` to all of it.
   */
  trail?: {
    name: TrailName;
    spine: 'flight' | 'landed' | 'arc' | 'line' | 'ring';
    tone: string;
    light?: string;
    span?: readonly [number, number];
    /** A `line` trail whose reach grows over the burst's `arc` seconds (a dash's length) instead of the recipe's frames. */
    paced?: boolean;
  };
  /** Sub-emitters: at this share of its life (1 its end) it starts a burst of `recipe` where it is (`pose`) or along the flight it flew (`flight`). */
  then?: readonly { recipe: string; at: number; inherit?: 'pose' | 'flight'; count?: number }[];
  /** Debris that comes to rest lies flat on the ground in its second tone as a mark, until it shrinks away. */
  settle?: 'mark';
  /** A smooth push of the air (lattice noise of `hash01`): pixels at its end, the noise's scale a pixel, its rate a second. */
  flow?: readonly [number, number, number];
  /** Its swell runs at its own pace (0.7 to 1.3 of the recipe's), so puffs side by side grow unevenly. */
  uneven?: boolean;
  /** Start on a ring of this many pixels across (pressed to the ground's slant) about the burst's point. */
  ring?: number;
}
