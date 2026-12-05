// What stands casts a flat shadow on the ground or the water: one light from the screen's left, whose height and
// front-to-back lean follow the day. Each caster is a few discs at its foot and up its height, each laid on the
// ground along the light, and its shadow is the smooth hull round them. A row's shadows are one outline set in one
// shape, the whole layer one tone over the ground: where shadows meet they merge and never darken twice.
import { duskInk } from '../../content/src/midgard-palette';
import { daylightHalfSpan, twilightLength } from '../../engine/src/day-cycle';
import { project, type Point } from '../../engine/src/geometry';
import { clamp } from '../../engine/src/numeric';
import { Rect } from '../../native-ui/src/types';
import { Curves } from './outline-curves';
import { ShapeNode, SceneNode } from './paint';
import { treeCrown, TreeKind, type Tree } from './tree-painter';
import type { Peak, PeakShape } from './mountain-peaks';

export const shadowRules = {
  /** How far the shadow turns from straight right, morning (up the screen) and evening (down it), at the horizon. */
  arc: (30 * Math.PI) / 180,
  /** Shadow length per pixel of height with the sun high, and with it low. */
  noonReach: 0.42,
  lowReach: 1.2,
  /** The shadow's tone and how much of it lies over the ground at noon in clear weather. */
  ink: duskInk,
  alpha: 0.5,
  /** How much fainter it is with the sun low, on its way to the night's none. */
  low: 0.35,
  /** From this zoom in, a shadow's outline takes more steps along its curve. */
  smoothZoom: 4,
  /** Rebuilt only once the light has turned this far or its reach changed by this share. */
  turnStep: (0.6 * Math.PI) / 180,
  /** Points of a shadow's hull its smooth outline is drawn through, and straight steps a span near and far. */
  knots: 9,
  stepsNear: 3,
  stepsFar: 2,
  /** How far past the view, as a share of its size each way, a row's shadows are drawn; moving farther redraws. */
  margin: 0.2,
  /** Casters a frame drawn again for a light that has moved on. */
  budget: 160,
  reachStep: 0.03,
  /** How much of a screen pixel of the World Tree's rise over the water is height (the rest is distance). */
  branchHeight: 0.5,
};

/** The day's light on the ground: which way shadows fall (a unit screen vector), how long and how dark. */
export interface Sunlight {
  dx: number;
  dy: number;
  /** Shadow length per pixel of height. */
  reach: number;
  /** 0 to 1 of the noon shadow's darkness. */
  strength: number;
  /** More steps along each outline's curve (near) or fewer (drawn back). */
  smooth: boolean;
  /** Changes only when the shadows' shape does. */
  key: number;
}

/**
 * The one light every shadow reads, from the time of day (`day` 0 to 1, noon 0.5), the year, how deep the night is
 * and how clear the sky (1 clear, toward 0 under rain). Morning throws shadows long up and right, noon short to the
 * right, evening long down and right; night throws none.
 */
export function sunlight(day: number, year: number, night: number, clear = 1, smooth = true): Sunlight {
  const from = day - 0.5,
    low = clamp(Math.abs(from) / (daylightHalfSpan(year) + twilightLength / 2), 0, 1),
    // Quantised, so rows built at different moments agree and nothing is rebuilt for a change no one sees.
    turn = Math.round((Math.sign(from) * shadowRules.arc * low) / shadowRules.turnStep),
    raw = shadowRules.noonReach + (shadowRules.lowReach - shadowRules.noonReach) * low * low,
    stretch = Math.round(Math.log(raw) / Math.log(1 + shadowRules.reachStep)),
    angle = turn * shadowRules.turnStep,
    strength = clamp((1 - shadowRules.low * low) * (1 - night) * clear, 0, 1);
  return {
    dx: Math.cos(angle),
    dy: Math.sin(angle),
    reach: Math.pow(1 + shadowRules.reachStep, stretch),
    strength,
    smooth,
    key: ((turn + 512) * 4096 + stretch + 2048) * 2 + (smooth ? 1 : 0),
  };
}

/** Points about which a shadow's hull is drawn, x and y pairs. */
type Ring = number[];
/** A disc of radius `r` at height `z` over a foot, laid on the ground along the light. */
function disc(ring: Ring, foot: Point, z: number, r: number, light: Sunlight, sideways = 0, n = 7): void {
  const cx = foot.x + sideways + light.dx * light.reach * z,
    cy = foot.y + light.dy * light.reach * z;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    ring.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.5);
  }
}
/** The convex hull of a ring, turning the same way every time, so outlines in one shape fill as one. */
export function hull(ring: Ring): Ring {
  const n = ring.length / 2,
    order = Array.from({ length: n }, (_, i) => i).sort((a, b) => ring[2 * a] - ring[2 * b] || ring[2 * a + 1] - ring[2 * b + 1]),
    cross = (o: number, a: number, b: number) =>
      (ring[2 * a] - ring[2 * o]) * (ring[2 * b + 1] - ring[2 * o + 1]) - (ring[2 * a + 1] - ring[2 * o + 1]) * (ring[2 * b] - ring[2 * o]),
    lower: number[] = [],
    upper: number[] = [];
  for (const i of order) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], i) <= 0) lower.pop();
    lower.push(i);
  }
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], i) <= 0) upper.pop();
    upper.push(i);
  }
  const all = lower.slice(0, -1).concat(upper.slice(0, -1)),
    out: Ring = [];
  for (const i of all) out.push(ring[2 * i], ring[2 * i + 1]);
  return out;
}
/** Appends a closed outline of smooth cubics (or straight edges where `sharp`) through a ring's points. */
/** A ring cut to its `most` points that carry its shape, dropping each time the one that turns least (Visvalingam). */
function simplified(ring: Ring, most: number): Ring {
  const xs: number[] = [],
    ys: number[] = [];
  for (let k = 0; k < ring.length; k += 2) xs.push(ring[k]), ys.push(ring[k + 1]);
  while (xs.length > most) {
    let least = Infinity,
      at = 0;
    for (let i = 0; i < xs.length; i++) {
      const a = (i + xs.length - 1) % xs.length,
        c = (i + 1) % xs.length,
        area = Math.abs((xs[i] - xs[a]) * (ys[c] - ys[a]) - (xs[c] - xs[a]) * (ys[i] - ys[a]));
      if (area < least) [least, at] = [area, i];
    }
    xs.splice(at, 1);
    ys.splice(at, 1);
  }
  const out: Ring = [];
  for (let i = 0; i < xs.length; i++) out.push(xs[i], ys[i]);
  return out;
}
/**
 * Appends a shadow's outline: the smooth closed curve through the hull's chief points, laid as short straight steps
 * along it (a few a span; more near), which read as round and cost ThorVG far less to prepare than cubics whenever
 * the view moves. Sharp outlines (buildings) keep their corners.
 */
function trace(curves: Curves, ring: Ring, sharp = false, smooth = true, most: number = shadowRules.knots): void {
  if (ring.length < 6) return;
  if (sharp) {
    curves.moveTo(ring[0], ring[1]);
    for (let k = 2; k < ring.length; k += 2) curves.lineTo(ring[k], ring[k + 1]);
    curves.close();
    return;
  }
  const knots = simplified(ring, most),
    n = knots.length / 2,
    x = (i: number) => knots[((i + n) % n) * 2],
    y = (i: number) => knots[((i + n) % n) * 2 + 1],
    steps = smooth ? shadowRules.stepsNear : shadowRules.stepsFar;
  curves.moveTo(x(0), y(0));
  for (let i = 0; i < n; i++)
    for (let k = 1; k <= steps; k++) {
      // Catmull-Rom between knots i and i + 1.
      const t = k / steps,
        t2 = t * t,
        t3 = t2 * t,
        a = -0.5 * t3 + t2 - 0.5 * t,
        b = 1.5 * t3 - 2.5 * t2 + 1,
        c = -1.5 * t3 + 2 * t2 + 0.5 * t,
        d = 0.5 * t3 - 0.5 * t2;
      curves.lineTo(a * x(i - 1) + b * x(i) + c * x(i + 1) + d * x(i + 2), a * y(i - 1) + b * y(i) + c * y(i + 1) + d * y(i + 2));
    }
  curves.close();
}
const castHull = (curves: Curves, ring: Ring, sharp = false, smooth = true) => trace(curves, hull(ring), sharp, smooth);

/** Something that casts: it appends its shadow's outlines for a light. `box` holds them at the longest light. */
export interface Caster {
  cast(curves: Curves, light: Sunlight): void;
  box: Rect;
}
/** The box a caster's shadow can lie in: its foot's reach, and its height laid out at the longest light either way. */
function reachBox(foot: Point, half: number, height: number): Rect {
  const far = height * shadowRules.lowReach,
    up = far * Math.sin(shadowRules.arc);
  return new Rect(foot.x - half, foot.y - half * 0.5 - up, 2 * half + far, half + 2 * up);
}

/** A tree: the shape of its canopy laid down, each kind its own. */
export function treeShadow(tree: Tree): Caster {
  const b = project(tree.foot.x, tree.foot.y),
    { halfWidth, height } = treeCrown(tree),
    s = tree.size,
    root = 5 * s;
  if (tree.kind === TreeKind.Snag) {
    const tall = 26 * 2.55 * Math.pow(s, 0.75) * 1.15 * tree.slender * (tree.variant < 0.3 ? 0.62 : 1) * 1.15;
    return {
      box: reachBox(b, 14 * s, tall),
      cast(curves, light) {
        const trunk: Ring = [];
        disc(trunk, b, 0, 2.4 * s, light, 0, 6);
        disc(trunk, b, tall, 0.8 * s, light, 0, 6);
        castHull(curves, trunk, false, light.smooth);
        // Two bare boughs reach off it, one each way.
        for (const [at, side] of [[0.5, 1], [0.7, -1]] as const) {
          const bough: Ring = [];
          disc(bough, b, tall * at, 1 * s, light, 0, 6);
          disc(bough, b, tall * at + 7 * s, 0.7 * s, light, side * 8 * s, 6);
          castHull(curves, bough, false, light.smooth);
        }
      },
    };
  }
  if (tree.kind === TreeKind.SnowySpruce) {
    const tiers = s < 0.8 ? 4 : 5,
      step = (height - 3 * s) / (tiers + 1.2);
    return {
      box: reachBox(b, halfWidth, height),
      cast(curves, light) {
        const trunk: Ring = [];
        disc(trunk, b, 0, 1.6 * s, light, 0, 6);
        disc(trunk, b, 3 * s, 1.6 * s, light, 0, 6);
        castHull(curves, trunk, false, light.smooth);
        // Each tier its own wedge, so the shadow keeps the spruce's steps.
        for (let t = 0; t < tiers; t++) {
          const z = 3 * s + t * step,
            ring: Ring = [];
          disc(ring, b, z, halfWidth * (1 - t / (tiers + 0.6)), light);
          disc(ring, b, z + step * 2.2, 1.2 * s, light, 0, 6);
          castHull(curves, ring, false, light.smooth);
        }
      },
    };
  }
  return {
    box: reachBox(b, halfWidth, height + root),
    cast(curves, light) {
      const ring: Ring = [];
      disc(ring, b, 0, 1.8 * s, light, 0, 6);
      disc(ring, b, root + height * 0.12, halfWidth * 0.95, light);
      disc(ring, b, root + height * 0.5, halfWidth * 0.6, light);
      disc(ring, b, root + height, 1.4 * s, light, 0, 6);
      castHull(curves, ring, false, light.smooth);
    },
  };
}
/** A peak: its base and its top laid along the light, from the lit face's edge round to the shaded side. */
export function peakShadow(peak: Peak | PeakShape): Caster {
  const b = project(peak.foot.x, peak.foot.y),
    height = peak.height ?? 100 + 160 * peak.rise,
    half = peak.half ?? height * 0.55,
    drop = peak.drop ?? half * 0.26,
    top = Math.max(-0.35, Math.min(0.35, peak.lean * 0.6)),
    apex = { x: b.x + top * half, y: b.y };
  return {
    box: reachBox(b, half, height),
    cast(curves, light) {
      const ring: Ring = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 2 * Math.PI;
        ring.push(b.x + Math.cos(a) * half * 0.96, b.y + drop * 0.2 + Math.sin(a) * (drop * 0.8 + half * 0.12));
      }
      disc(ring, apex, height * 0.55, half * 0.42, light);
      disc(ring, apex, height, half * 0.1, light, 0, 6);
      castHull(curves, ring, false, light.smooth);
    },
  };
}
/** A low rounded thing (a rock, an outcrop, a hill, a cone): its base and its top laid along the light. */
export function moundShadow(foot: Point, half: number, depth: number, height: number): Caster {
  return {
    box: reachBox(foot, half, height),
    cast(curves, light) {
      const ring: Ring = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * 2 * Math.PI;
        ring.push(foot.x + Math.cos(a) * half, foot.y + Math.sin(a) * depth);
      }
      disc(ring, foot, height * 0.6, half * 0.45, light);
      disc(ring, foot, height, half * 0.15, light, 0, 6);
      castHull(curves, ring, false, light.smooth);
    },
  };
}
/**
 * A building of `height` over the middle of its foot: its walls' foot, their eaves at about half its height and its
 * roof's top laid along the light, as one hull; its corners stay sharp. The walls stand a little inside the footprint.
 */
export function blockShadow(corners: readonly Point[], height: number): Caster {
  const footing = corners.map((p) => project(p.x, p.y)),
    middle = { x: footing.reduce((sum, p) => sum + p.x, 0) / footing.length, y: footing.reduce((sum, p) => sum + p.y, 0) / footing.length },
    ground = footing.map((p) => ({ x: middle.x + (p.x - middle.x) * 0.85, y: middle.y + (p.y - middle.y) * 0.85 })),
    half = Math.max(...ground.map((p) => Math.abs(p.x - middle.x)));
  return {
    box: reachBox(middle, half, height),
    cast(curves, light) {
      const ring: Ring = [],
        eaves = light.reach * height * 0.55,
        top = light.reach * height;
      for (const p of ground) ring.push(p.x, p.y);
      for (const p of ground) ring.push(p.x + light.dx * eaves, p.y + light.dy * eaves);
      for (const p of ground)
        ring.push(middle.x + (p.x - middle.x) * 0.35 + light.dx * top, middle.y + (p.y - middle.y) * 0.35 + light.dy * top);
      castHull(curves, ring, true);
    },
  };
}
/**
 * A limb lying on the water or arching over it (the wreath): its outline laid down along the light, each point by
 * how high it rises over the line between the limb's ends, and never less than a short way off its water line.
 */
export function limbShadow(edge: readonly Point[], ends: readonly [Point, Point], lying: number): Caster {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of edge) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  const rise = (p: Point) => {
    const [a, b] = ends,
      t = clamp((p.x - a.x) / (b.x - a.x || 1), 0, 1);
    return Math.max(lying, a.y + (b.y - a.y) * t - p.y);
  };
  const tallest = Math.max(...edge.map(rise));
  return {
    box: new Rect(left - 8, top - tallest * 1.2, right - left + 16 + tallest * shadowRules.lowReach, bottom - top + tallest * 2.4),
    cast(curves, light) {
      const ring: Ring = [];
      for (const p of edge) {
        const z = rise(p);
        ring.push(p.x + light.dx * light.reach * z, p.y + z + light.dy * light.reach * z);
      }
      trace(curves, ring, false, light.smooth, 28);
    },
  };
}
/**
 * The World Tree's flat silhouette laid down on the water: each point drawn down by its height over the sea and
 * along the light by as much (`shadowRules.branchHeight` of its rise over where it comes out of the water).
 */
export function branchMatrix(base: Point, light: Sunlight): number[] {
  const h = shadowRules.branchHeight,
    r = light.reach;
  return [1, -h * light.dx * r, h * light.dx * r * base.y, 0, 1 - h * (1 + light.dy * r), h * base.y * (1 + light.dy * r), 0, 0, 1];
}

/** One row's shadows: what stands in it, drawn into one shape, and the light it was last drawn for. */
export interface ShadowRow {
  scenery: Caster[];
  standing: Caster[];
  shape: ShapeNode | null;
  curves: Curves | null;
  bounds: Rect;
  /** The light's key it was drawn for, or -1 to draw again. */
  key: number;
  /** The stretch of the world it was drawn for (`ShadowState.serial`), and the box of what it holds there. */
  serial: number;
  drawn: Rect;
}
const emptyRow = (): ShadowRow => ({ scenery: [], standing: [], shape: null, curves: null, bounds: new Rect(), key: -1, serial: -1, drawn: new Rect() });
/** What the renderer keeps of the shadows. */
export interface ShadowState {
  layer: SceneNode;
  rows: ShadowRow[];
  light: Sunlight | null;
  /** The layer's opacity, as last set. */
  alpha: number;
  /** The row the turn of redrawing for a moved light starts from next frame. */
  next: number;
  /**
   * The stretch of the world round the view whose shadows are drawn, and its count: a row holds only the shadows
   * near the view (ThorVG prepares every outline of a shape again whenever the view moves, seen or not).
   */
  reach: Rect;
  serial: number;
}
export const shadowState = (layer: SceneNode): ShadowState => ({ layer, rows: [], light: null, alpha: -1, next: 0, reach: new Rect(), serial: 0 });
export function clearShadows(state: ShadowState): void {
  state.layer.remove();
  state.rows = [];
  state.reach = new Rect();
}
/** Sets what of a row casts: the trees, peaks and rocks of its scenery, or the buildings and landmarks standing in it. */
export function castRow(state: ShadowState, row: number, part: 'scenery' | 'standing', casters: Caster[]): void {
  while (state.rows.length <= row) state.rows.push(emptyRow());
  const at = state.rows[row];
  if (!casters.length && !at[part].length) return;
  at[part] = casters;
  at.key = -1;
  const all = [...at.scenery, ...at.standing];
  if (!all.length) {
    at.bounds = new Rect();
    at.shape?.reset();
    return;
  }
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { box } of all) {
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
  }
  at.bounds = new Rect(left, top, right - left, bottom - top);
}
/** Each caster's outlines for the light they were last cast in, so a new stretch of the world only gathers them. */
const castCache = new WeakMap<Caster, { key: number; codes: Uint8Array; points: Float32Array }>();
const scratch = new Curves();
function castOnce(caster: Caster, light: Sunlight, into: Curves): void {
  let kept = castCache.get(caster);
  if (!kept || kept.key !== light.key) {
    caster.cast(scratch.clear(), light);
    kept = { key: light.key, codes: scratch.codes.slice(0, scratch.commands), points: scratch.points.slice(0, scratch.used) };
    castCache.set(caster, kept);
  }
  into.append(kept.codes, kept.points);
}
/**
 * Shows the shadows under this light: the layer's darkness follows its strength, rows out of `view` are hidden and
 * rows in view are drawn again only when the light has moved on since they were drawn. Returns how many were drawn.
 */
export function showShadows(state: ShadowState, light: Sunlight, view: Rect, shown = true): number {
  state.light = light;
  const alpha = shown ? Math.round(255 * shadowRules.alpha * light.strength) : 0;
  if (alpha !== state.alpha) {
    state.alpha = alpha;
    state.layer.opacity(alpha);
  }
  if (!alpha) return 0;
  const [r, g, b] = shadowRules.ink,
    reach = state.reach;
  // The view has left the stretch drawn: a new stretch round it, every row in view drawn for it.
  if (!(view.x >= reach.x && view.y >= reach.y && view.x + view.w <= reach.x + reach.w && view.y + view.h <= reach.y + reach.h)) {
    const mx = view.w * shadowRules.margin,
      my = view.h * shadowRules.margin;
    state.reach = new Rect(view.x - mx, view.y - my, view.w + 2 * mx, view.h + 2 * my);
    state.serial++;
  }
  const near = state.reach,
    meets = (box: Rect) => box.x < near.x + near.w && box.x + box.w > near.x && box.y < near.y + near.h && box.y + box.h > near.y;
  let drawn = 0,
    budget = shadowRules.budget;
  const count = state.rows.length,
    first = count ? state.next % count : 0;
  for (let k = 0; k < count; k++) {
    const index = (first + k) % count,
      row = state.rows[index];
    if (!row.scenery.length && !row.standing.length) {
      if (row.shape?.alpha) row.shape.opacity(0);
      continue;
    }
    const whole = row.bounds.intersect(near);
    if (!(whole.w > 0 && whole.h > 0)) {
      if (row.shape?.alpha) row.shape.opacity(0);
      continue;
    }
    if (!row.shape) {
      row.shape = new ShapeNode().fill(r, g, b, 255).opacity(0);
      row.curves = new Curves();
      state.layer.add(row.shape);
    }
    // Drawn for another stretch of the world, or never: drawn at once. Drawn for a light a step ago: it waits its
    // turn, a few casters a frame, so the day's turning never costs one frame much.
    const fresh = row.key === -1 || row.serial !== state.serial;
    if (row.key !== light.key || fresh) {
      if (fresh || budget > 0) {
        const curves = row.curves!.clear();
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, cast = 0;
        for (const part of [row.scenery, row.standing])
          for (const caster of part) {
            const box = caster.box;
            if (!meets(box)) continue;
            castOnce(caster, light, curves);
            cast++;
            left = Math.min(left, box.x);
            top = Math.min(top, box.y);
            right = Math.max(right, box.x + box.w);
            bottom = Math.max(bottom, box.y + box.h);
          }
        if (!fresh) {
          budget -= cast;
          if (budget <= 0) state.next = index + 1;
        }
        row.drawn = cast ? new Rect(left, top, right - left, bottom - top) : new Rect();
        row.shape.curved(curves);
        row.key = light.key;
        row.serial = state.serial;
        drawn++;
      }
    }
    const overlap = row.drawn.intersect(view),
      want = overlap.w > 0 && overlap.h > 0 ? 255 : 0;
    if (row.shape.alpha !== want) row.shape.opacity(want);
  }
  return drawn;
}
