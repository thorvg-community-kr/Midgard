// The one particle system of the world: its pool, its clock, and the ways particles are born. A burst is born at a
// point, on a unit (following it), along a line (a trail) or over an area; a stream is born at a steady rate from
// one place for as long as it is asked for. Every random number is `hash01` of the world's seed, the burst's own
// seed, the particle's index and a salt, so the same seed gives the same burst on every run.
import { project, type Point } from '../../../engine/src/geometry';
import { hash01 } from '../../../engine/src/numeric';
import type { Town } from '../../../engine/src/town';
import type { WorldRendererState } from '../world-renderer-state';
import { burstCount, keptAt, particleBudget } from './particle-budget';
import { ParticleClock } from './particle-clock';
import { compile, recipeOfId, shapeOfId, within } from './particle-motion';
import { namedTone } from './particle-tones';
import { ParticlePool } from './particle-pool';
import { Priority, type Recipe } from './particle-recipe';
import type { RecipeName } from './particle-recipes';

export interface Burst {
  /** The ground point (tiles) it belongs to: where it is sorted, and where what falls lands. */
  foot: Point;
  /** The culling point when a flight is sorted by its destination. */
  visibleFrom?: Point;
  /** Where it is born, in pixels from the foot's own pixel; `lift` raises it. */
  dx?: number;
  dy?: number;
  lift?: number;
  /** The way it flies (screen radians); the recipe's own direction when unset. */
  angle?: number;
  /** Its own seed: the same seed gives the same particles. */
  seed: number;
  /** World clock time it is born at (the clock's now when unset); a recipe's delays add to it. */
  at?: number;
  /** Numbers of the recipe changed for this burst. */
  change?: Partial<Recipe>;
  /** Its tones as colours handed over, taken in turn, overriding the recipe's (indices from `toneOf`). */
  tones?: readonly number[];
  toneB?: number;
  /** One number that sizes the whole burst: its particles, their ways, offsets and scatter (a small fire). */
  scale?: number;
  /** The person it follows, or -1; a creature as `followCreature` of its id. */
  follow?: number;
  /** Its priority, the recipe's when unset. */
  priority?: Priority;
  /** A pixel row its particles land on, other than the foot's. */
  ground?: number;
  /** How high its flight bows above the straight way, in pixels: a shot's arc. */
  arc?: number;
  /** A flight handed down from a shot (start pixel, its whole way and its arc): what a trail's break is drawn along. */
  flight?: { x: number; y: number; vx: number; vy: number; arc: number; depthFrom?: number };
  /** The place of its first particle in a longer run (a stream's), for taking tones and shapes in turn. */
  first?: number;
}
interface Stream {
  /** The index of the next particle it will give. */
  next: number;
  /** When it was last asked for, so a stream that comes back into view starts full. */
  seen: number;
}
/** The `follow` of a burst that rides on a creature. */
export const followCreature = (id: number): number => -id - 2;
export class ParticleSystem {
  readonly pool = new ParticlePool(particleBudget.capacity);
  readonly clock = new ParticleClock();
  /** Live particles of each recipe, by its id, and of each priority. */
  readonly perRecipe = new Int32Array(256);
  readonly perPriority = new Int32Array(Priority.Odin + 1);
  readonly streams = new Map<string, Stream>();
  /** Where Odin's foot is now (tiles), so what is born near him is kept first. */
  focus: Point | null = null;
  /** Particles dropped by the budget since the start, for measurements. */
  dropped = 0;
  /**
   * The frame clock, set each frame while the world stands (the title's still scene): the fire's smoke and the drifting
   * leaves go on while the world's clock does not move. Null in a game: particles run on the world's clock.
   */
  standing: number | null = null;
  constructor(readonly town: Town, readonly seed: number) {}
  /** The clock time particles are born and posed by, before any hold. */
  worldNow(): number {
    return this.standing ?? this.town.clock();
  }
  /** The random number `salt` of particle `k` of a burst of `seed`. The recipe is not in it: two recipes of one
   * seed (a dark shard and the light one on it) pair up. */
  private random(seed: number, k: number, salt: number): number {
    return hash01(this.seed, seed, k * 16 + salt, 0x9a27);
  }
  /** A slot for a particle of `priority`: a free one, else the weakest live one below it, else -1. */
  private slot(priority: Priority): number {
    const free = this.pool.take();
    if (free >= 0) return free;
    let below = 0;
    for (let p = 0; p < priority; p++) below += this.perPriority[p];
    if (!below) return -1;
    const pool = this.pool,
      now = this.clock.time(this.worldNow());
    let best = -1,
      bestPriority = 99,
      bestLeft = Infinity;
    for (let i = 0; i < pool.count; i++) {
      const p = pool.priority[i];
      if (p >= priority || p > bestPriority) continue;
      const left = pool.born[i] + pool.life[i] - now;
      if (p < bestPriority || left < bestLeft) {
        best = i;
        bestPriority = p;
        bestLeft = left;
      }
    }
    if (best >= 0) this.forget(best);
    return best;
  }
  /** Takes particle `i` out of the counts (its slot is reused or freed by the caller). */
  private forget(i: number): void {
    this.perRecipe[recipeOfId(this.pool.recipe[i]).base]--;
    this.perPriority[this.pool.priority[i]]--;
  }
  /** Ends the oldest live particle of a recipe. */
  private endOldest(base: number): void {
    const pool = this.pool;
    let oldest = -1;
    for (let i = 0; i < pool.count; i++)
      if (recipeOfId(pool.recipe[i]).base === base && (oldest < 0 || pool.born[i] < pool.born[oldest])) oldest = i;
    if (oldest >= 0) this.end(oldest);
  }
  /** Ends every live particle born of a burst of `seed` (remains drawn up off the ground); how many ended. */
  endSeed(seed: number): number {
    const pool = this.pool,
      want = seed >>> 0;
    let ended = 0;
    // From the back: an ended particle takes the last one's place, which has been looked at already.
    for (let i = pool.count - 1; i >= 0; i--)
      if (pool.seed[i] === want) {
        this.end(i);
        ended++;
      }
    return ended;
  }
  /** Ends particle `i`. */
  end(i: number): void {
    this.forget(i);
    this.pool.free(i);
  }
  clear(): void {
    this.pool.clear();
    this.perRecipe.fill(0);
    this.perPriority.fill(0);
    this.streams.clear();
    this.clock.clear();
  }
  /** How many particles live now. */
  get live(): number {
    return this.pool.count;
  }
  /**
   * Makes one burst of `name`; `zoom` is the view's, which thins a wide view's bursts. Returns how many were born.
   */
  burst(name: RecipeName, burst: Burst, zoom = 1, wind = 0, bornAt?: number): number {
    const r = compile(name, burst.change),
      clockNow = this.worldNow(),
      focus = this.focus,
      distance = focus ? Math.hypot(burst.foot.x - focus.x, burst.foot.y - focus.y) : Infinity,
      priority = keptAt(burst.priority ?? r.priority, distance),
      load = this.pool.count / this.pool.capacity,
      room = r.replace ? r.cap : r.cap - this.perRecipe[r.base];
    let count = Math.min(room, burstCount(r.count, r.lean, priority, zoom, load));
    if (count <= 0) {
      this.dropped += Math.max(0, r.count);
      return 0;
    }
    const scale = burst.scale ?? 1,
      grow = zoom < particleBudget.wide && r.count > 1 ? particleBudget.wideSize : 1,
      foot = project(burst.foot.x, burst.foot.y),
      px = foot.x + (burst.dx ?? 0),
      py = foot.y + (burst.dy ?? 0) - (burst.lift ?? 0),
      way = burst.angle ?? r.direction ?? 0,
      born = bornAt ?? this.clock.time(burst.at ?? clockNow),
      row = Math.floor(burst.foot.x + burst.foot.y),
      followed = burst.follow ?? -1,
      tones = burst.tones,
      seed = burst.seed >>> 0,
      all = r.count;
    let made = 0;
    for (let k = 0; k < count; k++) {
      // A recipe that replaces gives up its oldest when it is at its cap.
      if (r.replace && this.perRecipe[r.base] >= r.cap) this.endOldest(r.base);
      const i = this.slot(priority);
      if (i < 0) {
        this.dropped += count - k;
        break;
      }
      const h = (salt: number) => this.random(seed, k, salt),
        a = r.even ? way + (k / all) * Math.PI * 2 + (h(1) - 0.5) * 0.3 : way + (h(1) - 0.5) * r.spread,
        cos = Math.cos(a),
        sin = Math.sin(a),
        speed = within(r.speed, h(2)) * scale,
        offset = (r.offset ?? 0) * scale,
        ring = (r.ring ?? 0) * scale,
        p = this.pool;
      p.x[i] = px + cos * (offset + ring) + (r.scatter ? (h(6) - 0.5) * 2 * r.scatter[0] * scale : 0);
      p.y[i] = py + sin * (offset + ring * 0.5) + (r.scatter ? (h(7) - 0.5) * 2 * r.scatter[1] * scale : 0);
      p.vx[i] = cos * speed;
      p.vy[i] = sin * speed * (r.squash ?? 1) + (r.rise ?? 0) * scale;
      p.ground[i] = burst.ground ?? foot.y;
      p.born[i] = born + within(r.delay, h(4)) + (r.stagger ?? 0) * k;
      p.life[i] = within(r.life, h(3), 0.4);
      p.landed[i] = -1;
      p.size[i] = within(r.size, h(5), 1) * scale * grow;
      p.angle[i] = within(r.angle, h(8)) + (r.align === 'spin' ? a : 0);
      p.spin[i] = within(r.spin, h(9));
      p.phase[i] = h(10) * Math.PI * 2;
      p.wind[i] = wind;
      p.recipe[i] = r.id;
      const own = tones?.length ? tones : r.toneIds,
        turn = k + (burst.first ?? 0),
        shape = r.shapeIds[turn % r.shapeIds.length];
      // A shape cut from a sheet keeps its own traced ink unless it is given one.
      p.tone[i] = r.steps && !tones?.length ? 0xffff : own.length ? own[turn % own.length] : inkTone(shape, 0);
      p.toneB[i] = burst.toneB ?? (r.toneBId !== 0xffff || own.length ? r.toneBId : inkTone(shape, 1));
      p.row[i] = row;
      p.follow[i] = followed;
      p.followX[i] = burst.foot.x;
      p.followY[i] = burst.foot.y;
      p.arc[i] = (burst.arc ?? 0) * scale;
      p.fired[i] = 0;
      const flight = burst.flight;
      p.depthFrom[i] = flight?.depthFrom ?? NaN;
      if (flight) {
        p.x[i] = flight.x;
        p.y[i] = flight.y;
        p.vx[i] = flight.vx;
        p.vy[i] = flight.vy;
        p.arc[i] = flight.arc;
      }
      p.seed[i] = seed;
      p.priority[i] = priority;
      p.shape[i] = shape;
      p.variant[i] = Math.floor(h(11) * 251);
      this.perRecipe[r.base]++;
      this.perPriority[priority]++;
      made++;
    }
    return made;
  }
  /**
   * Keeps a stream of `name` going from `burst.foot` at `rate` a second for as long as it is asked for each frame.
   * Particle `n` of the stream is born at `(n + phase) / rate`; one that comes back into view is filled at once
   * with what would be in the air.
   */
  stream(key: string, name: RecipeName, rate: number, burst: Burst, zoom = 1, wind = 0, phase = 0): void {
    const now = this.clock.time(this.worldNow()),
      r = compile(name, burst.change),
      life = typeof r.life === 'number' ? r.life : r.life[1];
    let stream = this.streams.get(key);
    const fresh = !stream || now - stream.seen > 0.5 || now < stream.seen;
    if (!stream) this.streams.set(key, (stream = { next: 0, seen: now }));
    if (fresh) stream.next = Math.max(0, Math.ceil((now - life) * rate - phase));
    stream.seen = now;
    const last = Math.floor(now * rate - phase);
    // Never more than a life's worth at once, whatever the gap.
    if (last - stream.next > rate * life + 2) stream.next = last - Math.ceil(rate * life);
    for (; stream.next <= last; stream.next++)
      this.burst(name, { ...burst, seed: hash01(stream.next, burst.seed, 0x57) * 4294967295, first: stream.next }, zoom, wind, (stream.next + phase) / rate);
  }
  /** Forgets streams not asked for in the last second, so a long game does not keep them all. */
  sweepStreams(): void {
    const now = this.clock.time(this.worldNow());
    for (const [key, stream] of this.streams) if (now - stream.seen > 1) this.streams.delete(key);
  }
}
/** The traced ink of layer `layer` of a shape, as a tone. */
function inkTone(shape: number, layer: number): number {
  const ink = shapeOfId(shape).inks?.[layer];
  return ink ? namedTone(ink) : layer ? 0xffff : namedTone('void');
}
const systems = new WeakMap<WorldRendererState, ParticleSystem>();
/** The particle system of a renderer for `town`; a new town starts a new one. */
export function particlesOf(s: WorldRendererState, town: Town): ParticleSystem {
  let system = systems.get(s);
  if (!system || system.town !== town) {
    system = new ParticleSystem(town, town.map?.().seed?.() ?? 0);
    systems.set(s, system);
  }
  return system;
}
/** The live system without starting one, for drawing and tests. */
export const liveParticles = (s: WorldRendererState): ParticleSystem | undefined => systems.get(s);
