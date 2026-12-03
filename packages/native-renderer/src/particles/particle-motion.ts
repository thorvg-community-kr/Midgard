// Where a particle is at an age, from the numbers it was born with: closed forms, so a capture or a test at a
// given time always sees the same thing however the frames fell.
import { hash01 } from '../../../engine/src/numeric';
import { namedTone, toneAt, toneOf } from './particle-tones';
import type { ParticlePool } from './particle-pool';
import { particleShapes, type ParticleShape, type ShapeName } from './particle-shapes';
import type { Range, Recipe } from './particle-recipe';
import { recipes, type RecipeName } from './particle-recipes';

/** A recipe with its names turned into indices, ready for the pool. */
export interface Compiled extends Recipe {
  /** Its row in the list the pool refers to, and the row of the recipe it was changed from (caps count by it). */
  id: number;
  base: number;
  name: RecipeName;
  toneIds: number[];
  toneBId: number;
  shapeIds: number[];
  layerToneIds: number[];
  /** The trail's tone and its companion's, as indices (0xffff none). */
  trailTone: number;
  trailLight: number;
}
export const shapeList: ShapeName[] = Object.keys(particleShapes) as ShapeName[];
export const shapeOfId = (id: number): ParticleShape => particleShapes[shapeList[id]];
const compiled = new Map<string, Compiled>();
export const compiledList: Compiled[] = [];
/** What is read while a particle is posed: a burst that changes one of these is drawn by a row of its own. */
const posed = [
  'motion', 'travel', 'gravity', 'drag', 'ground', 'sway', 'wind', 'drift', 'align', 'sizeCurve', 'end', 'start',
  'aspect', 'thin', 'stretch', 'steps', 'held', 'layer', 'tier', 'attachment', 'pales', 'fade', 'least', 'lofted', 'still',
  'trail', 'then', 'settle', 'flow', 'uneven',
] as const;
/** Rows a changed recipe may add before changes share the nearest row already made. */
const variantRows = 240;
const sharedChanges = new WeakMap<Partial<Recipe>, Map<RecipeName, Compiled>>();
/** A fixed variation used by many hits or footfalls. Compile it on first use, in the usual recipe and palette order. */
export function sharedRecipeChange(change: Partial<Recipe>): Readonly<Partial<Recipe>> {
  sharedChanges.set(change, new Map());
  return Object.freeze(change);
}
/** A recipe by name, with any of its numbers changed for one burst. */
export function compile(name: RecipeName, change?: Partial<Recipe>): Compiled {
  let base = compiled.get(name);
  if (!base) {
    const recipe = recipes[name] as Recipe;
    base = {
      ...recipe,
      id: compiledList.length,
      base: compiledList.length,
      name,
      toneIds: recipe.tones.map(namedTone),
      toneBId: recipe.toneB ? namedTone(recipe.toneB) : 0xffff,
      shapeIds: (recipe.shapes ?? [recipe.shape]).map((shape) => shapeList.indexOf(shape)),
      layerToneIds: (recipe.layerTones ?? []).map(namedTone),
      trailTone: recipe.trail ? namedTone(recipe.trail.tone) : 0xffff,
      trailLight: recipe.trail?.light ? namedTone(recipe.trail.light) : 0xffff,
    };
    compiled.set(name, base);
    compiledList.push(base);
  }
  if (!change) return base;
  const shared = sharedChanges.get(change), kept = shared?.get(name);
  if (kept) return kept;
  let row = base;
  if (posed.some((key) => change[key] !== undefined)) {
    const key = name + JSON.stringify(posed.map((k) => change[k] ?? null)) + (change.steps ? JSON.stringify(change.tones) : '');
    let found = compiled.get(key);
    if (!found && compiledList.length < variantRows) {
      found = named({ ...base, ...change, id: compiledList.length, base: base.id }, change);
      compiled.set(key, found);
      compiledList.push(found);
    }
    row = found ?? base;
  }
  const result = named({ ...row, ...change, id: row.id, base: base.id }, change);
  shared?.set(name, result);
  return result;
}
/** Turns the names a change gives into indices. */
function named(out: Compiled, change: Partial<Recipe>): Compiled {
  if (change.tones) out.toneIds = change.tones.map(namedTone);
  if (change.toneB) out.toneBId = namedTone(change.toneB);
  if (change.trail) {
    out.trailTone = namedTone(change.trail.tone);
    out.trailLight = change.trail.light ? namedTone(change.trail.light) : 0xffff;
  }
  if (change.shape || change.shapes) out.shapeIds = (change.shapes ?? [change.shape!]).map((shape) => shapeList.indexOf(shape));
  return out;
}
export const recipeOfId = (id: number): Compiled => compiledList[id];
/** A value of a range at `u` in [0, 1). */
export const within = (range: Range | undefined, u: number, fallback = 0): number =>
  range === undefined ? fallback : typeof range === 'number' ? range : range[0] + (range[1] - range[0]) * u;

/** Smooth value noise in [0, 1) on a lattice of `hash01`: continuous in space and time, the same on every run. */
function noise(x: number, y: number, salt: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy,
    sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy),
    a = hash01(7, ix, iy, salt),
    b = hash01(7, ix + 1, iy, salt),
    c = hash01(7, ix, iy + 1, salt),
    d = hash01(7, ix + 1, iy + 1, salt);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const unit = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
/** Small anticipation, an early overshooting peak, then a shrinking breakup. */
function popScale(t: number): number {
  if (t < 0.14) return 0.55 + 0.63 * easeOut(t / 0.14);
  if (t < 0.32) return 1.18 - 0.18 * smooth((t - 0.14) / 0.18);
  return 1;
}
/** The share of its life a magnet's piece lifts, and where it stops hanging and is pulled. */
const lifted = 0.22,
  hung = 0.36;
/** How far along its way a magnet's piece is at `t`: still while it lifts and hangs, then faster and faster. */
export const magnetTravel = (t: number): number => Math.pow(unit((t - hung) / (1 - hung)), 2.4);
function sizeAt(r: Recipe, t: number, age: number, life: number): number {
  switch (r.sizeCurve) {
    case 'magnet':
      return t < lifted
        ? 0.5 + 0.65 * easeOut(t / lifted)
        : t < hung
          ? 1.15 - 0.15 * smooth((t - lifted) / (hung - lifted))
          : 1 - 0.7 * smooth(unit((magnetTravel(t) - 0.35) / 0.65));
    case 'pop':
      return popScale(t) * (1 + ((r.end ?? 0.4) - 1) * unit((t - 0.32) / 0.68));
    case 'shrink':
      return t < 0.6 ? 1 : 1 - 0.75 * ((t - 0.6) / 0.4);
    case 'swell':
      return (r.start ?? 1) + ((r.end ?? 1) - (r.start ?? 1)) * t;
    case 'emerge':
      return easeOut(unit(age / 0.12)) * smooth(unit((life - age) / 0.28));
    case 'blink':
      return Math.min(1, t / 0.06, (1 - t) / 0.17);
    default:
      return 1;
  }
}
/** The step of thinning (0 whole, 1 to 3 thinner) a particle has reached. */
export function fadeStep(r: Recipe, t: number): number {
  switch (r.fade) {
    case 'alpha':
      return t < 0.75 ? 0 : t < 0.83 ? 1 : t < 0.92 ? 2 : 3;
    case 'wisp':
      return t < 0.05 ? 2 : t < 0.12 ? 1 : t < 0.6 ? 0 : t < 0.75 ? 1 : t < 0.88 ? 2 : 3;
    default:
      return 0;
  }
}
const fadeShares = [1, 0.72, 0.45, 0.2];
const faded = new Map<number, number>();
/** The see-through tone a tone thins to at `step`. */
function thinner(tone: number, step: number): number {
  if (!step) return tone;
  const key = tone * 4 + step;
  let found = faded.get(key);
  if (found === undefined) {
    const t = toneAt(tone);
    found = toneOf(t.rgb, t.alpha * fadeShares[step]);
    faded.set(key, found);
  }
  return found;
}
/** One particle's pose, written into here so a frame allocates nothing. */
export interface Pose {
  x: number;
  y: number;
  /** The particle's frame: a 2 by 2 matrix (column x then column y). */
  a: number;
  b: number;
  c: number;
  d: number;
  tone: number;
  toneB: number;
  /** How many times its shape's own size it is drawn, for culling. */
  reach: number;
  /** How high above its straight way a shot's arc has carried it, in pixels. */
  height: number;
  /** How far it is through its life, 0 to 1. */
  t: number;
  /** Come to rest as a mark on the ground. */
  settled: boolean;
  /** A leaf turned over: its tones change places. */
  flip: boolean;
}
/**
 * Poses particle `i` at particle time `now`; false while it waits to be born (it is not drawn). `wind` is the
 * world's wind, `dx`, `dy` how far the one it follows has moved since it was born, `grow` the size of a wide view.
 */
export function pose(p: ParticlePool, i: number, r: Compiled, now: number, out: Pose, dx: number, dy: number, grow: number): boolean {
  let age = now - p.born[i];
  if (age < 0) return false;
  if (r.held) age = Math.floor((age * 60) / r.held) * (r.held / 60);
  const life = p.life[i],
    t = Math.min(1, age / life),
    movingEnd = r.attachment === 'flightEnd',
    x0 = p.x[i] + (movingEnd ? 0 : dx),
    y0 = p.y[i] + (movingEnd ? 0 : dy),
    vx = p.vx[i] + (movingEnd ? dx : 0),
    vy = p.vy[i] + (movingEnd ? dy : 0);
  out.height = 0;
  out.settled = false;
  out.flip = false;
  let x = x0,
    y = y0,
    angle = p.angle[i],
    sy = r.aspect ?? 1,
    stretch = 1;
  if (r.motion === 'ease') {
    const magnet = r.travel === 'magnet',
      travel = r.travel === 'linear' ? t : r.travel === 'out' ? easeOut(t) : magnet ? magnetTravel(t) : easeOut(t) - 0.06 * Math.sin(Math.PI * unit(t / 0.12));
    const arc = p.arc[i],
      // A shot's arc bows over its life; a magnet's piece over its pull, from where it hung.
      bow = magnet ? travel : t;
    x += vx * travel + (r.drift ?? 0) * t * t + (r.wind ?? 0) * p.wind[i] * t * t;
    y += vy * travel + (r.gravity ?? 0) * t * t - 4 * arc * bow * (1 - bow);
    if (magnet) y -= (r.lift ?? 0) * smooth(unit(t / lifted)) * (1 - travel);
    if (r.sway) x += r.sway[0] * (r.sway[2] ? t : 1) * Math.sin(r.sway[1] * t + p.phase[i]);
    if (r.flow) {
      // The air pushes it sideways and up, more as it goes: sampled where it started and at its age.
      const [amount, scale, rate] = r.flow,
        nx = x0 * scale + p.phase[i],
        ny = y0 * scale + age * rate;
      x += amount * t * (noise(nx, ny, 1) - 0.5) * 2;
      y -= amount * t * noise(nx, ny, 2) * 0.6;
    }
    if (r.align === 'spin' || r.align === 'fixed') angle += p.spin[i] * t;
    // Along its way as it is now: the bow of an arc turns a shot down as it falls.
    else if (r.align === 'velocity') angle = Math.atan2(vy + 2 * (r.gravity ?? 0) * t - 4 * arc * (1 - 2 * t), vx || 1e-6);
    else angle = 0;
    out.height = 4 * arc * bow * (1 - bow);
  } else if (r.motion === 'ballistic') {
    const g = r.gravity ?? 0,
      k = r.drag ?? 0,
      at = (s: number) => (k > 0 ? (1 - Math.exp(-k * s)) / k : s),
      ground = p.ground[i];
    let landed = p.landed[i];
    if (r.ground && landed < 0) {
      const yAt = (s: number) => y0 + vy * at(s) + 0.5 * g * s * s;
      // Down through its ground after its height: find the moment it met it, once.
      if (yAt(age) >= ground && (vy * Math.exp(-k * age) + g * age) > 0) {
        let lo = 0,
          hi = age;
        for (let n = 0; n < 12; n++) {
          const mid = (lo + hi) / 2;
          if (yAt(mid) >= ground && vy * Math.exp(-k * mid) + g * mid > 0) hi = mid;
          else lo = mid;
        }
        landed = p.landed[i] = hi;
      }
    }
    const s = landed >= 0 && age > landed ? landed : age;
    x += vx * at(s) + (r.wind ?? 0) * p.wind[i] * t * t;
    y += vy * at(s) + 0.5 * g * s * s;
    if (landed >= 0 && age > landed) {
      y = ground;
      if (r.settle) out.settled = true;
      if (r.ground === 'bounce') {
        // One small hop on, then still.
        const u = unit((age - landed) / 0.15),
          speed = Math.abs(vy * Math.exp(-k * landed) + g * landed);
        x += vx * Math.exp(-k * landed) * 0.02 * u;
        y -= Math.min(3, 0.012 * speed) * 4 * u * (1 - u);
      }
    }
    if (r.align === 'spin' || r.align === 'fixed') angle += p.spin[i] * Math.min(t, landed >= 0 ? landed / life + 0.1 * unit((age - landed) / 0.15) : t);
    else if (r.align === 'velocity') angle = Math.atan2(vy * Math.exp(-k * age) + g * age, vx * Math.exp(-k * age) || 1e-6);
    else angle = 0;
    if (r.stretch) stretch = 1 + r.stretch * Math.hypot(vx, vy);
  } else {
    // A leaf curls down to its ground, turning edge on as it goes (`flutterLeaf` before the particles).
    const arc = Math.sin(Math.PI * t),
      turn = p.phase[i] + t * 8.5;
    x += vx * t * (1.32 - 0.32 * t) + arc * 3.5 * Math.sin(turn) + (r.wind ?? 0) * p.wind[i] * t;
    y += (p.ground[i] - y0) * t * (0.45 + 0.55 * t) - arc * (3 + 4.8 * Math.cos(turn));
    angle = 0.16 + 0.75 * Math.sin(turn);
    const roll = Math.cos(turn * 1.35);
    sy *= 0.16 + 0.84 * Math.abs(roll);
    // Turned over, it shows its other side: its two tones change places.
    out.flip = roll < 0;
  }
  if (r.thin !== undefined) sy *= 1 + (r.thin - 1) * easeIn(t);
  // An uneven puff swells at its own pace.
  let k = p.size[i] * grow * sizeAt(r, r.uneven ? Math.min(1, t * (0.7 + 0.6 * (p.phase[i] / (Math.PI * 2)))) : t, age, life);
  // Settled, it lies flat on the ground.
  if (out.settled) sy *= 0.5;
  if (r.fade === 'shrink' && t > 0.75) k *= 1 - easeIn((t - 0.75) / 0.25);
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  out.x = x;
  out.y = y;
  out.a = cos * k * stretch;
  out.b = sin * k * stretch;
  out.c = -sin * k * sy;
  out.d = cos * k * sy;
  // Its tone: its own, or the step of the recipe's tones it has reached; thinned at its end by the recipe's fade.
  let tone = p.tone[i];
  if (tone === 0xffff) {
    const steps = r.steps;
    let step = 0;
    if (steps) while (step + 1 < steps.length && t >= steps[step + 1]) step++;
    tone = r.toneIds[Math.min(step, r.toneIds.length - 1)];
  }
  const fade = fadeStep(r, t);
  out.tone = thinner(tone, fade);
  out.toneB = p.toneB[i] === 0xffff ? 0xffff : thinner(p.toneB[i], fade);
  out.reach = Math.max(k * stretch, k * Math.abs(sy));
  out.t = t;
  return true;
}
