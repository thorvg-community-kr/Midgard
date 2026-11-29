// Flat painterly building blocks shared by combat text, contact effects, bars and telegraphs.
import { project, tileHalfHeight, tileHalfWidth, type Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import type { Hit, Monster } from '../../engine/src/person';
import { StrikeKind } from '../../engine/src/strike-kind';
import { SceneNode, ShapeNode, type Rgb } from './paint';
import { lit, shade } from '../../content/src/midgard-palette';
import type { WorldRendererState } from './world-renderer-state';
import { Tier, type Extent } from './combat-depth';
import type { Recipe } from './particles/particle-recipe';
import { smoothLoop } from './particles/particle-shapes';
import type { RecipeName } from './particles/particle-recipes';

/**
 * The tones of the combat look, each a material of the one palette (`midgard-palette.json`), by the role it plays:
 * the user's earthy accents, the dusk under every shape, the frost of the rings.
 */
export const tone = {
  teal: shade('pine'),
  sage: lit('moss'),
  rust: shade('lava'),
  peach: lit('plaster'),
  ochre: lit('ochre'),
  olive: lit('soil'),
  brown: lit('beam'),
  sand: lit('bone'),
  leaf: lit('land'),
  /** Dusk indigo: the unlit side of the world art. */
  dusk: lit('void'),
  /** Dark mass under combat shapes and the outline of combat text. */
  ink: shade('void'),
  pale: lit('limewash'),
  /** Frost family of the look guide, for the Frost Ring only. */
  frost: lit('sky'),
  frostDeep: shade('water'),
  rime: lit('rime'),
  /** The hallowed ground's leaves. */
  grove: lit('turf'),
} as const satisfies Record<string, Rgb>;

/** Screen radii of a ground circle `radius` tiles wide, in the iso projection. */
export const groundRadii = (radius: number) => ({
  rx: radius * tileHalfWidth * Math.SQRT2,
  ry: radius * tileHalfHeight * Math.SQRT2,
});

/** A cheap stable hash in [0, 1) so effects look the same on every run. */
export function jitter(seed: number, i: number): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(i + 1, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

export const ease = {
  out: (t: number) => 1 - (1 - t) * (1 - t),
  in: (t: number) => t * t,
  smooth: (t: number) => t * t * (3 - 2 * t),
};
export const unit = (t: number) => Math.max(0, Math.min(1, t));

/** A calligraphic crescent: sharp tips, belly `width` thick, bowed by `bow`. Centred on the origin along x. */
export function appendBlade(shape: ShapeNode, length: number, width: number, bow = 0.35): ShapeNode {
  const h = length / 2,
    lift = length * bow;
  return shape
    .moveTo(-h, 0)
    .cubicTo(-h * 0.45, -lift - width, h * 0.45, -lift - width, h, 0)
    .cubicTo(h * 0.4, -lift + width * 0.15, -h * 0.4, -lift + width * 0.15, -h, 0)
    .close();
}
/** A closed smooth loop through `pts` onto a shape (`smoothLoop`: sharp only at the corners listed). */
export function appendSmooth(shape: ShapeNode, pts: readonly number[], sharp: readonly number[] = [], tension = 1): ShapeNode {
  const loop = smoothLoop(pts, sharp, tension);
  shape.moveTo(loop[0], loop[1]);
  for (let j = 2; j + 5 < loop.length; j += 6) shape.cubicTo(loop[j], loop[j + 1], loop[j + 2], loop[j + 3], loop[j + 4], loop[j + 5]);
  return shape.close();
}
/** A faceted rock standing on y = 0: rounded facets on a flat foot. */
export function appendRock(shape: ShapeNode, size: number, seed: number): ShapeNode {
  const t = (i: number) => 0.75 + jitter(seed, i) * 0.5;
  return appendSmooth(
    shape,
    [-size * t(1), 0, -size * 0.7 * t(2), -size * 0.9 * t(3), size * 0.1, -size * 1.5 * t(4), size * 0.8 * t(5), -size * 0.8 * t(6), size * t(7), 0],
    [0, 4],
    0.75,
  );
}
/** A scalloped cloud of overlapping lobes on a flat base. */
export function appendCloud(
  shape: ShapeNode,
  rx: number,
  ry: number,
  lobes: number,
  seed: number,
): ShapeNode {
  for (let i = 0; i < lobes; i++) {
    const u = lobes > 1 ? i / (lobes - 1) : 0.5,
      x = (u * 2 - 1) * rx * 0.75,
      r = ry * (0.55 + 0.45 * Math.sin(Math.PI * u)) * (0.85 + jitter(seed, i) * 0.3);
    shape.appendCircle(x, -r * 0.6, r * 1.15, r);
  }
  return shape;
}
/** A long tapered streak along +x ending at the origin: a hair-thin tail at -length, widest just behind the head. */
export function appendStreak(shape: ShapeNode, length: number, width: number): ShapeNode {
  const neck = -Math.min(length * 0.18, 8);
  return shape
    .moveTo(-length, 0)
    .cubicTo(-length * 0.6, -width * 0.2, neck * 1.6, -width / 2, neck, -width / 2)
    .cubicTo(neck * 0.5, -width / 2, -width * 0.2, -width * 0.15, 0, 0)
    .cubicTo(-width * 0.2, width * 0.15, neck * 0.5, width / 2, neck, width / 2)
    .cubicTo(neck * 1.6, width / 2, -length * 0.6, width * 0.2, -length, 0)
    .close();
}
/** An upward chevron, the point at the top: rounded at its arms' ends. */
export function appendChevron(shape: ShapeNode, width: number, height: number, thick: number): ShapeNode {
  return appendSmooth(
    shape,
    [-width / 2, 0, 0, -height, width / 2, 0, width / 2 - thick * 0.7, thick * 0.4, 0, -height + thick, -width / 2 + thick * 0.7, thick * 0.4],
    [1, 4],
    0.55,
  );
}
/** A flat ring segment from `from` to `to` (0..1 of a turn, clockwise from the top). */
export function appendArc(
  shape: ShapeNode,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  thick: number,
  from: number,
  to: number,
): ShapeNode {
  const span = to - from;
  if (span <= 0.001) return shape;
  const steps = Math.max(2, Math.ceil(span * 28)),
    at = (k: number, r: number, s: number) => {
      const a = (from + span * k) * Math.PI * 2 - Math.PI / 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * s] as const;
    };
  for (let i = 0; i <= steps; i++) {
    const [x, y] = at(i / steps, rx, ry);
    if (i) shape.lineTo(x, y);
    else shape.moveTo(x, y);
  }
  const k = (rx - thick) / rx;
  for (let i = steps; i >= 0; i--) {
    const [x, y] = at(i / steps, rx - thick, ry * k);
    shape.lineTo(x, y);
  }
  return shape.close();
}

/** A calligraphic arc on a ground ellipse from angle `a0` to `a1` (radians, clockwise on screen): both tips
 * sharp, `width` at its belly, the belly toward the head when `tail` > `head`. `bias` puts the width outside. */
export function appendTaperArc(
  shape: ShapeNode,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  width: number,
  tail = 0.5,
  head = 0.3,
  bias = 0.5,
): ShapeNode {
  const span = a1 - a0;
  if (Math.abs(span) < 1e-3 || width <= 0 || rx <= 0) return shape;
  // Few stations: the two edges are splines through them, sharp only at the tips.
  const n = Math.max(4, Math.ceil(Math.abs(span) * 3)),
    k = ry / rx,
    w = (v: number) => width * Math.min(v / tail, 1) ** 1.3 * Math.min((1 - v) / head, 1) ** 1.1,
    pts: number[] = [];
  for (let i = 0; i <= n; i++) {
    const v = i / n,
      a = a0 + span * v,
      r = rx + w(v) * bias;
    pts.push(Math.cos(a) * r, Math.sin(a) * r * k);
  }
  for (let i = n - 1; i > 0; i--) {
    const v = i / n,
      a = a0 + span * v,
      r = rx - w(v) * (1 - bias);
    pts.push(Math.cos(a) * r, Math.sin(a) * r * k);
  }
  return appendSmooth(shape, pts, [0, n]);
}
/** A burst star: long and short points in turn with curved hollows between them, hand-cut by `seed`. */
export function appendStar(shape: ShapeNode, r: number, spikes: number, seed: number, inner = 0.42): ShapeNode {
  const count = spikes,
    turn = jitter(seed, 90) * Math.PI,
    tip = (i: number) => {
      const j = jitter(seed, (i % count) * 2 + 91),
        a = turn + ((i % count) / count) * Math.PI * 2,
        reach = r * ((i % count) % 2 ? 0.62 : 1) * (0.88 + j * 0.24);
      return [Math.cos(a) * reach, Math.sin(a) * reach];
    };
  const [x0, y0] = tip(0);
  shape.moveTo(x0, y0);
  for (let i = 0; i < count; i++) {
    const [ax, ay] = tip(i),
      [bx, by] = tip(i + 1),
      mid = turn + ((i + 0.5) / count) * Math.PI * 2,
      depth = r * inner * (0.9 + jitter(seed, i * 2 + 92) * 0.2),
      mx = Math.cos(mid) * depth,
      my = Math.sin(mid) * depth;
    shape.cubicTo(ax + (mx - ax) * 0.8, ay + (my - ay) * 0.8, bx + (mx - bx) * 0.8, by + (my - by) * 0.8, bx, by);
  }
  return shape.close();
}
export function flat(color: Rgb, alpha = 255): ShapeNode {
  return new ShapeNode().fill(color[0], color[1], color[2], alpha);
}

/** One animated flat piece of an effect, posed every frame from its own little script. */
export interface Piece {
  node: ShapeNode;
  /** Start offset in screen pixels from the effect's anchor, and the drift over its life. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Extra downward pull at the end of its life (pixels). */
  fall: number;
  angle: number;
  spin: number;
  size: number;
  /** Scale at the end of its life, as a share of `size`. */
  end: number;
  /** A pressure wave expands from the point of contact throughout its life. */
  wave?: boolean;
  /** Height kept at the end (1 keeps the shape, smaller thins a slash out). */
  thin: number;
  delay: number;
  life: number;
  alpha: number;
  /** Where it is drawn; the effect's own tier when unset. */
  tier?: Tier;
  /** Screen offset of the ground point it stands on, from the effect's ground point (standing pieces). */
  foot?: { x: number; y: number };
  /** How far its outline reaches from its position, for culling (long streaks, wide arcs). */
  reach?: number;
}
/** Local box round where pieces go over their lives. */
export function extentOf(pieces: readonly Piece[]): Extent {
  const e = { x0: -24, y0: -24, x1: 24, y1: 24 };
  for (const p of pieces) {
    const r = (p.reach ?? 14) * p.size * 1.2;
    for (const [x, y] of [
      [p.x, p.y],
      [p.x + p.vx, p.y + p.vy + p.fall],
    ]) {
      e.x0 = Math.min(e.x0, x - r);
      e.y0 = Math.min(e.y0, y - r);
      e.x1 = Math.max(e.x1, x + r);
      e.y1 = Math.max(e.y1, y + r);
    }
  }
  return e;
}
/** The same pieces and sprays, drawn in `tier`. */
export const inTier = <T extends Piece | Spray>(tier: Tier, parts: T[], foot?: { x: number; y: number }): T[] =>
  parts.map((p) => Object.assign(p, { tier, ...(foot ? { foot } : {}) }));
export function piece(node: ShapeNode, fields: Partial<Omit<Piece, 'node'>>): Piece {
  return {
    node,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    fall: 0,
    angle: 0,
    spin: 0,
    size: 1,
    end: 0.4,
    thin: 1,
    delay: 0,
    life: 0.4,
    alpha: 255,
    ...fields,
  };
}
/** Small anticipation, an early overshooting peak, then a shrinking breakup. */
export function popScale(t: number): number {
  if (t < 0.14) return 0.55 + 0.63 * ease.out(t / 0.14);
  if (t < 0.32) return 1.18 - 0.18 * ease.smooth((t - 0.14) / 0.18);
  return 1;
}
/** Poses a piece at `age` seconds after its effect started; false once it is done. */
export function posePiece(p: Piece, age: number): boolean {
  const t = (age - p.delay) / p.life;
  if (t < 0) {
    p.node.opacity(0);
    return true;
  }
  if (t >= 1) {
    p.node.opacity(0);
    return false;
  }
  // A short pull back before the burst, then the drift slows down.
  const travel = ease.out(t) - 0.06 * Math.sin(Math.PI * unit(t / 0.12)),
    k = p.size * (p.wave ? 0.22 + 0.78 * ease.out(t) : popScale(t) * (1 + (p.end - 1) * unit((t - 0.32) / 0.68))),
    angle = p.angle + p.spin * t,
    c = Math.cos(angle),
    s = Math.sin(angle),
    thin = 1 + (p.thin - 1) * ease.in(t);
  p.node.transform([
    k * c,
    -k * s * thin,
    p.x + p.vx * travel,
    k * s,
    k * c * thin,
    p.y + p.vy * travel + p.fall * t * t,
    0,
    0,
    1,
  ]);
  // Pieces leave mostly by shrinking; only the last quarter fades.
  p.node.opacity(Math.round(p.alpha * (t < 0.75 ? 1 : 1 - ease.in((t - 0.75) / 0.25))));
  return true;
}

/**
 * Particles an effect asks for, born at its point (`x`, `y` pixels from the effect's anchor, lifted) when the
 * effect starts: a recipe of `particles/particle-recipes.ts` with a few of its numbers changed.
 */
export interface Spray {
  recipe: RecipeName;
  x: number;
  y: number;
  angle?: number;
  seed: number;
  change?: Partial<Recipe>;
  /** Its tones, taken in turn: colours of the combat look. */
  tones?: readonly Rgb[];
  /** Where it is drawn; the effect's own tier when unset. */
  tier?: Tier;
  /** Screen offset of the ground point it stands on, from the effect's ground point (standing sprays). */
  foot?: { x: number; y: number };
  /** Seconds after the effect starts. */
  delay?: number;
}
/** What an effect is made of: shaped pieces it poses itself, and sprays of particles. */
export type Look = (Piece | Spray)[];
export const isSpray = (part: Piece | Spray): part is Spray => 'recipe' in part;
const spray = (recipe: RecipeName, seed: number, fields: Partial<Spray>): Spray => ({ recipe, seed, x: 0, y: 0, ...fields });

/** Small warm accent shards flung along `angle`. */
export function shards(
  seed: number,
  count: number,
  angle: number,
  spread: number,
  reach: number,
  colors: readonly Rgb[],
  from: { x: number; y: number } = { x: 0, y: 0 },
): Spray[] {
  return [spray('shard', seed, { x: from.x, y: from.y, angle, tones: colors, change: { count, spread, speed: [reach * 0.6, reach * 1.2] } })];
}
/** Leaf-shaped motes rising off a figure. */
export function motes(seed: number, count: number, colors: readonly Rgb[], rise: number): Spray[] {
  return [spray('mote', seed, { y: 4, tones: colors, change: { count, speed: [rise, rise + 8] } })];
}
/** Shards set round a ground ellipse, flying outward: a dark one under each lighter one. */
export function shardRing(
  seed: number,
  count: number,
  rx: number,
  reach: number,
  main: Rgb,
  accent: Rgb,
  delay = 0,
  under: Rgb = tone.ink,
): Spray[] {
  const ring = { count, ring: rx, speed: reach };
  return [
    spray('shard-ring-under', seed, { tones: [under], delay, change: ring }),
    spray('shard-ring', seed, { tones: [accent, main, main], delay, change: ring }),
  ];
}
export function chevrons(color: Rgb, count: number): Piece[] {
  return Array.from({ length: count }, (_, i) => [
    piece(appendChevron(flat(tone.ink, 220), 11, 6, 3), { y: 2, vy: -16, delay: i * 0.14, life: 0.9, end: 0.8 }),
    piece(appendChevron(flat(color), 9, 5, 2.1), {
      y: 1.6,
      vy: -16,
      delay: i * 0.14 + 0.01,
      life: 0.88,
      end: 0.8,
    }),
  ]).flat();
}
/** A dark puff of dust with a lighter one riding on it, `width` pixels across. */
export function dust(seed: number, width: number, dark: Rgb = tone.brown, light: Rgb = tone.sand): Spray[] {
  return [
    spray('dust', seed, { tones: [dark], change: { size: width * 0.8 } }),
    spray('dust-light', seed + 1, { x: width * 0.12, y: -1, tones: [light], change: { size: width * 0.64 } }),
  ];
}
/** Wave fronts rolling outward by replacement: each front is a broken ring drawn at its own radius, so its
 * line keeps its weight instead of growing with a scale. */
export function waveFronts(
  seed: number,
  rx: number,
  ry: number,
  fronts: readonly number[],
  arcs: number,
  width: number,
  main: Rgb,
  companion: Rgb,
  step: number,
  life: number,
): Piece[] {
  const out: Piece[] = [];
  fronts.forEach((share, f) => {
    const gap = 0.22 + jitter(seed, f) * 0.12,
      w = width * (1.15 - share * 0.5);
    for (let i = 0; i < arcs; i++) {
      const a0 = ((i + jitter(seed, f * 13 + i) * 0.3) / arcs) * Math.PI * 2 + f * 0.7,
        a1 = a0 + (Math.PI * 2) / arcs - gap,
        // The near half of a ground ring reads thicker.
        near = 1 + 0.35 * Math.sin((a0 + a1) / 2),
        drift = { vx: Math.cos((a0 + a1) / 2) * rx * 0.08, vy: Math.sin((a0 + a1) / 2) * ry * 0.08 },
        timing = { delay: f * step, life, end: 0.85, ...drift };
      out.push(
        piece(appendTaperArc(flat(companion), rx * share - w * 0.6, ry * share - w * 0.3, a0 + 0.08, a1 - 0.05, w * 0.55 * near, 0.45, 0.45), {
          ...timing,
          delay: timing.delay + 0.03,
          reach: rx * share,
        }),
        piece(appendTaperArc(flat(main), rx * share, ry * share, a0, a1, w * near, 0.45, 0.45), {
          ...timing,
          reach: rx * share + w,
        }),
      );
    }
  });
  return out;
}

/** How an ordinary blow landed, read defensively until every blow carries it. */
interface StrikeFields {
  serial: bigint;
  strike?: StrikeKind;
  primary?: boolean;
}
export const strikeOfHit = (hit: StrikeFields): StrikeKind => hit.strike ?? StrikeKind.Single;
export const isPrimary = (hit: StrikeFields): boolean => hit.primary ?? true;
/** Blows from one attacker at one moment are one swing: a cleave or a pierce. */
export function swingsOf(hits: readonly Hit[]): Hit[][] {
  const groups = new Map<string, Hit[]>();
  for (const hit of hits) {
    const key =
      !hit.onPerson && hit.attacker !== undefined && hit.attacker >= 0
        ? `${hit.attacker}:${hit.at}`
        : `s${hit.serial}`;
    const group = groups.get(key);
    if (group) group.push(hit);
    else groups.set(key, [hit]);
  }
  return [...groups.values()];
}
interface Layers {
  bars: SceneNode;
  effects: SceneNode;
  text: SceneNode;
}
const layers = new WeakMap<WorldRendererState, Layers>();
/** Bars under effects under text, all above the fog in the screen-space combat layer. */
export function combatLayers(s: WorldRendererState): Layers {
  let found = layers.get(s);
  if (!found) {
    found = { bars: new SceneNode(), effects: new SceneNode(), text: new SceneNode() };
    layers.set(s, found);
  }
  for (const layer of [found.bars, found.effects, found.text])
    if (!s.combat.children.includes(layer)) s.combat.add(layer);
  return found;
}
/** World-pixel anchor of a ground point. */
export const anchorOf = (at: Point): Point => project(at.x, at.y);
/** Visible to the player and near the view, so effects are not built for unseen fights. */
export function onView(s: WorldRendererState, at: Point, margin = 96): boolean {
  if (s.currentVisibility.sample(at) < 119) return false;
  if (!s.viewWidth || !s.viewHeight) return true;
  const screen = s.view.toScreen(anchorOf(at), s.viewWidth, s.viewHeight);
  return (
    screen.x > -margin &&
    screen.y > -margin &&
    screen.x < s.viewWidth + margin &&
    screen.y < s.viewHeight + margin * 2
  );
}
/** Older fake towns in tests have no combat cues. */
export const cuesOf = (town: Town) => town.combatEvents?.() ?? [];
/** Older saves have only the point of contact. A neighbour that merely moved nearby was never struck. */
export function struckCreature(hit: Hit, monsters: readonly Monster[]): Monster | undefined {
  if (hit.creature !== undefined) return monsters.find(m => m.id === hit.creature);
  return monsters.find(m => Math.hypot(m.position.x - hit.to.x, m.position.y - hit.to.y) < 0.01);
}
