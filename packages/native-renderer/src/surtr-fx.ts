// A study of Surtr's effects (the user, 2026-12-06: "Surtr's skill effects are far too hard to see. Devise effects that
// are visible and have impact, and make a comparison page."). Two looks beside today's, chosen by `?surtrFx=now|a|b`:
// A, silhouette and contrast: a dark char field with a pale-hot front filling it, then a one-drawing pale flash, a
// big flat star, dark-rimmed flame masses, lava cracks in char that lie a while, heavy molten chunks and ash smoke.
// B, motion and weight: a pulsing mark with sparks rising off it and a shadow growing under what falls; meteors with
// long tails, a runner of fire racing down Surtr's line, tall columns that punch up past the crowd, the sweep's fire
// fanning across in the order of the swing, rocks thrown and broken arcs of ash. Pictures only: every time, area and
// hurt is the engine's. Today's mark under a reworked one is hidden while the study's look is on.
import { bossAfield } from '../../engine/src/boss-raids';
import { isSurtr } from '../../engine/src/campaign-steps';
import { CombatCue, type CombatEvent } from '../../engine/src/combat-events';
import type { MarkShape } from '../../engine/src/danger-marks';
import { distance, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { lit, shade } from '../../content/src/midgard-palette';
import { crowded } from './boss-held';
import { anchorOf, appendShapeOutline } from './boss-mark-shapes';
import { appendSmooth, cuesOf, groundRadii, onView, unit } from './combat-paint';
import { SceneNode, ShapeNode, type Rgb } from './paint';
import { burstAt, streamAt } from './particles/particle-emitters';
import { ParticleTier, Priority, type Recipe } from './particles/particle-recipe';
import { recipes, type RecipeName } from './particles/particle-recipes';
import { namedTone } from './particles/particle-tones';
import type { Burst } from './particles/particle-system';
import type { WorldRendererState } from './world-renderer-state';

export type SurtrFxLook = 'now' | 'a' | 'b';
export const surtrFxRules = {
  look: 'now' as SurtrFxLook,
  /** A: the pale-hot front's width (share of the way out) and the dark rim's pad past the true edge (tiles). */
  front: 0.16,
  rim: 0.12,
  /** B: the mark's pulse quickens from `slow` to `fast` beats a second as it fills. */
  slow: 2,
  fast: 9,
  /** B: the runner of Surtr's line races its length over this many seconds before the line burns. */
  runner: 0.42,
  /** B: a meteor falls from this high and this far back over its last `flight` seconds. */
  meteor: { fall: 330, slant: 170, flight: 0.75 },
};
if (typeof location !== 'undefined') {
  const v = new URLSearchParams(location.search).get('surtrFx');
  if (v === 'now' || v === 'a' || v === 'b') surtrFxRules.look = v;
}
const { Ground, Standing } = ParticleTier;

const surtrRecipes = {
  // ---- A: silhouette and contrast ----
  /** The burnt ground a strike leaves: a dark char stain that lies a while and shrinks away. */
  'sfa-char': {
    shape: 'stain', count: 1, lean: 1, life: [2.4, 2.8], motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 24,
    sizeCurve: 'pop', end: 1, tones: ['void.shade@235'], toneB: 'ash.shade@235', still: true, held: 3, layer: 0, tier: Ground,
    priority: Priority.Moment, cap: 24, fade: 'shrink',
  },
  /** Lava cracks glowing in the char, lying with it. */
  'sfa-crack': {
    shape: 'crack', count: 1, lean: 1, life: [2, 2.4], motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 20,
    sizeCurve: 'emerge', tones: ['lava'], toneB: 'glass', still: true, held: 2, layer: 1, tier: Ground,
    priority: Priority.Moment, cap: 120, fade: 'shrink',
  },
  /** One drawing of a big flat star where it lands. */
  'sfa-star': {
    shape: 'burst', count: 1, lean: 1, life: 0.07, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 16,
    sizeCurve: 'steady', tones: ['limewash'], toneB: 'glass', held: 2, layer: 2, tier: Standing,
    priority: Priority.Moment, cap: 24, fade: 'none',
  },
  /** A mass of flame: its dark rim (`-under`, larger, the same places by the same seed) and its hot body. */
  'sfa-mass-under': {
    shape: 'tongue', count: 3, lean: 2, life: [0.7, 0.95], motion: 'ease', travel: 'out', speed: [4, 9], spread: 0.3,
    direction: -Math.PI / 2, scatter: [10, 3.5], sway: [1, 10], align: 'upright', size: [23, 30], aspect: 1.25, least: 12,
    sizeCurve: 'pop', end: 0.25, tones: ['void.shade'], toneB: 'fire.shade', stagger: 0.04, layer: 0, held: 2,
    tier: Standing, priority: Priority.Moment, cap: 60, fade: 'shrink', skipWithReducedMotion: true,
  },
  'sfa-mass': {
    shape: 'tongue', count: 3, lean: 2, life: [0.66, 0.9], motion: 'ease', travel: 'out', speed: [4, 9], spread: 0.3,
    direction: -Math.PI / 2, scatter: [10, 3.5], sway: [1, 10], align: 'upright', size: [17, 23], aspect: 1.25, least: 9,
    sizeCurve: 'pop', end: 0.25, tones: ['lava'], toneB: 'glass', stagger: 0.04, layer: 1, held: 2,
    tier: Standing, priority: Priority.Moment, cap: 60, fade: 'shrink', skipWithReducedMotion: true,
  },
  /** Heavy molten chunks thrown off: they arc, hop and lie as char. */
  'sfa-chunk': {
    shape: 'facet', count: 6, lean: 3, life: [1.1, 1.5], motion: 'ballistic', speed: [90, 150], spread: 1.8,
    direction: -Math.PI / 2, gravity: 340, drag: 0.4, ground: 'bounce', settle: 'mark', spin: [-6, 6], angle: [0, 3.1],
    align: 'spin', size: [2.8, 4], least: 4.5, sizeCurve: 'steady', tones: ['lava', 'glass'], toneB: 'void.shade', layer: 1,
    held: 2, tier: Standing, priority: Priority.Moment, cap: 80, fade: 'shrink', stagger: 0.01, skipWithReducedMotion: true,
  },
  /** A dark column of ash smoke after: heavy puffs rising and widening. */
  'sfa-smoke': {
    shape: 'puff', count: 4, lean: 2, life: [1.3, 1.7], motion: 'ease', travel: 'out', speed: [40, 70], spread: 0.25,
    direction: -Math.PI / 2, scatter: [6, 2], wind: 10, align: 'upright', size: [9, 13], uneven: true, sizeCurve: 'swell',
    start: 0.5, end: 1.6, tones: ['void.shade@215', 'ash.shade@215'], toneB: 'ash@200', delay: 0.18, stagger: 0.09, layer: 0,
    held: 4, tier: Standing, priority: Priority.Blow, cap: 48, fade: 'alpha', skipWithReducedMotion: true,
  },
  // ---- B: motion and weight ----
  /** Sparks rising off a filling mark. */
  'sfb-spark': {
    shape: 'dot', count: 1, lean: 1, life: [0.5, 0.75], motion: 'ease', travel: 'out', speed: [22, 38], spread: 0.5,
    direction: -Math.PI / 2, scatter: [14, 6], align: 'upright', size: [0.9, 1.3], least: 2.2, sizeCurve: 'blink',
    tones: ['glass', 'lava', 'fire.shade'], steps: [0, 0.4, 0.8], held: 2, layer: 2, tier: Standing,
    priority: Priority.Crowd, cap: 80, fade: 'none', skipWithReducedMotion: true,
  },
  /** A burning rock falling far in at a slant with a long tail, and the darker mass behind it. */
  'sfb-meteor': {
    shape: 'rock', count: 1, lean: 1, life: 0.75, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'spin',
    spin: [-5, 5], size: 7.5, least: 14, sizeCurve: 'steady', tones: ['glass'], toneB: 'lava', layer: 2, tier: Standing,
    lofted: true, priority: Priority.Moment, cap: 16, fade: 'none', skipWithReducedMotion: true,
    trail: { name: 'meteorTail', spine: 'flight', tone: 'fire.shade', light: 'lava', span: [1, 0] },
  },
  'sfb-meteor-under': {
    shape: 'rock', count: 1, lean: 1, life: 0.75, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'spin',
    spin: [-5, 5], size: 10, least: 18, sizeCurve: 'steady', tones: ['void.shade'], toneB: 'fire.shade', layer: 1, tier: Standing,
    lofted: true, priority: Priority.Moment, cap: 16, fade: 'none', skipWithReducedMotion: true,
  },
  /** The runner's head racing down the line. */
  'sfb-runner': {
    shape: 'fireball', count: 1, lean: 1, life: 0.42, motion: 'ease', travel: 'linear', speed: 0, spread: 0, align: 'velocity',
    size: 3.2, least: 12, sizeCurve: 'steady', tones: ['lava'], toneB: 'glass', layer: 2, tier: Standing,
    priority: Priority.Moment, cap: 6, fade: 'none', skipWithReducedMotion: true,
    trail: { name: 'fireTail', spine: 'flight', tone: 'fire.shade', light: 'lava', span: [1, 0] },
  },
  /** A tall column of fire punching up: its dark body under and its hot core. */
  'sfb-column-under': {
    shape: 'tongue', count: 4, lean: 2, life: [0.55, 0.75], motion: 'ease', travel: 'out', speed: [70, 120], spread: 0.08,
    direction: -Math.PI / 2, scatter: [5, 1.5], sway: [1.2, 8], align: 'upright', size: [20, 26], aspect: 2.4, least: 14,
    sizeCurve: 'pop', end: 0.3, uneven: true, tones: ['fire.shade'], toneB: 'void.shade', stagger: 0.03, layer: 0, held: 2,
    tier: Standing, priority: Priority.Moment, cap: 72, fade: 'shrink', skipWithReducedMotion: true,
  },
  'sfb-column': {
    shape: 'tongue', count: 4, lean: 2, life: [0.5, 0.7], motion: 'ease', travel: 'out', speed: [70, 120], spread: 0.08,
    direction: -Math.PI / 2, scatter: [5, 1.5], sway: [1.2, 8], align: 'upright', size: [13, 17], aspect: 2.4, least: 9,
    sizeCurve: 'pop', end: 0.3, uneven: true, tones: ['lava', 'glass'], toneB: 'limewash', stagger: 0.03, layer: 1, held: 2,
    tier: Standing, priority: Priority.Moment, cap: 72, fade: 'shrink', skipWithReducedMotion: true,
  },
  /** Rocks thrown high off a column or the sweep. */
  'sfb-rock': {
    shape: 'rock', count: 4, lean: 2, life: [0.9, 1.2], motion: 'ballistic', speed: [130, 200], spread: 1.2,
    direction: -Math.PI / 2, gravity: 420, drag: 0.3, ground: 'bounce', settle: 'mark', spin: [-7, 7], align: 'spin',
    size: [3, 4.2], least: 5, sizeCurve: 'steady', tones: ['ash'], toneB: 'void.shade', layer: 1, held: 2, tier: Standing,
    priority: Priority.Moment, cap: 64, fade: 'shrink', skipWithReducedMotion: true,
  },
  /** Fire wedges flung on along a sweep. */
  'sfb-wedge': {
    shape: 'shard', count: 3, lean: 2, life: [0.32, 0.44], motion: 'ease', travel: 'out', speed: [40, 70], spread: 0.5,
    squash: 0.6, align: 'velocity', size: [5, 7], least: 7, sizeCurve: 'pop', end: 0.3, tones: ['lava', 'glass'],
    toneB: 'fire.shade', layer: 2, held: 2, tier: Standing, priority: Priority.Moment, cap: 60, fade: 'shrink',
    skipWithReducedMotion: true,
  },
  /** Broken arcs of ash running out over the ground. */
  'sfb-arc': {
    shape: 'kick', count: 10, lean: 5, life: [0.45, 0.6], motion: 'ease', travel: 'out', speed: [16, 24], spread: 0.25,
    even: true, ring: 30, squash: 0.5, rise: -2, align: 'upright', size: [5, 7], uneven: true, sizeCurve: 'swell', start: 0.6,
    end: 1.6, tones: ['ash.shade@225'], toneB: 'ash@225', layer: 0, held: 3, tier: Ground, priority: Priority.Moment,
    cap: 120, fade: 'alpha', skipWithReducedMotion: true,
  },
} satisfies Record<string, Recipe>;
Object.assign(recipes, surtrRecipes);
type Name = keyof typeof surtrRecipes | RecipeName;
const burst = (s: WorldRendererState, town: Town, name: Name, b: Burst) => burstAt(s, town, name as RecipeName, b);

type Pattern = 'sweep' | 'rain' | 'pillars' | 'eruption' | 'line';
const patterns = new Set(['sweep', 'rain', 'pillars', 'eruption']);
const lineRadius = 0.75;
/** Which Surtr pattern a telegraph or strike cue is, or none while today's look is on or he is not afield. */
function patternOf(town: Town, event: CombatEvent): Pattern | null {
  if (surtrFxRules.look === 'now') return null;
  const boss = bossAfield(town);
  if (!boss || !isSurtr(boss)) return null;
  if (event.text.startsWith('boss:')) {
    const name = event.text.slice(5);
    return patterns.has(name) ? (name as Pattern) : null;
  }
  return !event.text && event.creature < 0 && Math.abs(event.radius - lineRadius) < 0.01 ? 'line' : null;
}
const shapeOf = (event: CombatEvent): MarkShape => event.mark ?? { kind: 'round', at: { ...event.position }, radius: event.radius };
const toward = (from: Point, a: number, r: number): Point => ({ x: from.x + Math.cos(a) * r, y: from.y + Math.sin(a) * r });
/** Ground points spread over a shape: a round's middle, along a sector's arc from one edge to the other. */
function spots(shape: MarkShape, count: number, share = 0.7): Point[] {
  if (shape.kind === 'round') return [shape.at];
  if (shape.kind === 'sector')
    return Array.from({ length: count }, (_, i) =>
      toward(shape.at, shape.facing + shape.half * 0.85 * (count > 1 ? (i / (count - 1)) * 2 - 1 : 0), shape.inner + (shape.radius - shape.inner) * share));
  return Array.from({ length: count }, (_, i) => {
    const u = (i + 0.5) / count;
    return { x: shape.from.x + (shape.to.x - shape.from.x) * u, y: shape.from.y + (shape.to.y - shape.from.y) * u };
  });
}
/** A round's uneven outline on the ground's slant about its middle, reaching `share` of its radius plus `pad` tiles. */
function appendRound(node: ShapeNode, radius: number, pad: number, share: number, seed: number): ShapeNode {
  const { rx, ry } = groundRadii(radius * share + pad), pts: number[] = [], n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, r = 1 + 0.05 * Math.sin(3 * a + seed) + 0.03 * Math.sin(5 * a + seed * 1.7);
    pts.push(Math.cos(a) * rx * r, Math.sin(a) * ry * r);
  }
  return appendSmooth(node, pts, [], 1);
}
const outline = (node: ShapeNode, shape: MarkShape, pad: number, share: number, seed: number) =>
  shape.kind === 'round' ? appendRound(node, shape.radius, pad, share, seed) : appendShapeOutline(node, shape, pad, share, 0.04, seed);

// ---- The marks ----
interface Telegraph {
  pattern: Pattern;
  shape: MarkShape;
  at: number;
  duration: number;
  seed: number;
  /** Its place in Surtr's line, from his feet. */
  index: number;
  node: SceneNode;
  rim: ShapeNode;
  field: ShapeNode;
  front: ShapeNode;
  built: number;
  meteor?: boolean;
  ran?: boolean;
}
interface State {
  town: Town;
  next: bigint;
  marks: Telegraph[];
}
const states = new WeakMap<WorldRendererState, State>();
const fill = (node: ShapeNode, c: Rgb, a: number) => node.fill(c[0], c[1], c[2], a);
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const onTwos = (t: number) => Math.floor(t * 30 + 1e-6) / 30;

/** Reads the cues for Surtr's telegraphs, draws the study's marks over the ground and hides today's under them. */
export function updateSurtrFx(s: WorldRendererState, town: Town, hide: readonly { at: number; center: Point; node: SceneNode }[]): void {
  let state = states.get(s);
  const layer = s.combatGround;
  if (!state || state.town !== town) {
    if (state) for (const m of state.marks) layer.remove(m.node);
    state = { town, next: 0n, marks: [] };
    states.set(s, state);
  }
  const now = town.clock();
  let lineIndex = 0, lineAt = -1;
  for (const event of cuesOf(town)) {
    if (event.serial < state.next) continue;
    state.next = event.serial + 1n;
    if (event.cue !== CombatCue.Telegraph || event.radius <= 0) continue;
    const pattern = patternOf(town, event);
    if (!pattern || now - event.at > Math.max(0.1, event.duration) || !onView(s, event.position, 300)) continue;
    if (pattern === 'line') {
      lineIndex = lineAt === event.at ? lineIndex + 1 : 0;
      lineAt = event.at;
    }
    const node = new SceneNode(), rim = new ShapeNode(), field = new ShapeNode(), front = new ShapeNode().fillRule('evenOdd');
    node.add(rim).add(field).add(front);
    layer.add(node);
    state.marks.push({ pattern, shape: shapeOf(event), at: event.at, duration: Math.max(0.2, event.duration), seed: Number(event.serial % 100000n), index: pattern === 'line' ? lineIndex : 0, node, rim, field, front, built: -1 });
  }
  state.marks = state.marks.filter((m) => {
    const age = now - m.at;
    if (age > m.duration + 0.03 || age < -0.5) {
      layer.remove(m.node);
      return false;
    }
    for (const h of hide) if (Math.abs(h.at - m.at) < 1e-6 && distance(h.center, anchorOf(m.shape)) < 0.2) h.node.opacity(0);
    if (!layer.children.includes(m.node)) layer.add(m.node);
    const a = project(anchorOf(m.shape).x, anchorOf(m.shape).y);
    m.node.transform([1, 0, a.x, 0, 1, a.y, 0, 0, 1]);
    const held = onTwos(Math.max(0, age)), drawing = Math.round(held * 30);
    if (surtrFxRules.look === 'a') drawA(town, m, held, drawing);
    else drawB(s, town, m, held, drawing);
    return true;
  });
}
/** A: a dark rim past the true edge, a char field over the whole of it, and a pale-hot front filling it from its
 * anchor, which reaches the rim on the blow; its last drawings flash the whole field pale. */
function drawA(town: Town, m: Telegraph, held: number, drawing: number): void {
  if (m.built === drawing) return;
  m.built = drawing;
  const r = surtrFxRules, night = town.climate?.().night ?? 0, p = unit(held / m.duration),
    open = unit(held / 0.12), share = 0.15 + 0.85 * p, w = r.front * (m.shape.kind === 'band' ? 0.6 : 1),
    last = m.duration - held < 0.1;
  fill(outline(m.rim.reset(), m.shape, r.rim, open, m.seed), shade('fire'), 235);
  fill(outline(m.field.reset(), m.shape, 0, open, m.seed), last ? lit('limewash') : mix(shade('void'), shade('ash'), 0.3), last ? 200 : 228);
  m.front.reset();
  if (!last) {
    outline(m.front, m.shape, 0, share, m.seed);
    if (share - w > 0.05) outline(m.front, m.shape, 0, share - w, m.seed);
    fill(m.front, mix(lit('glass'), lit('limewash'), 0.25 + 0.4 * night), 245);
  }
}
/** B: the mark's field in the lava's deep shade, beating faster as it fills; sparks rise off it; a shadow grows under
 * a meteor and the meteor falls in; the line's runner races from Surtr's feet to its end as it burns. */
function drawB(s: WorldRendererState, town: Town, m: Telegraph, held: number, drawing: number): void {
  const r = surtrFxRules, p = unit(held / m.duration), left = m.duration - held;
  if (m.built !== drawing) {
    m.built = drawing;
    const beats = r.slow + (r.fast - r.slow) * p * p, phase = (held * beats) % 1,
      beat = phase < 0.35 ? 1 - phase / 0.35 : 0, open = unit(held / 0.12);
    fill(outline(m.rim.reset(), m.shape, 0.06, open, m.seed), shade('void'), 150 + Math.round(60 * p));
    fill(outline(m.field.reset(), m.shape, 0, open, m.seed), mix(shade('lava'), lit('glass'), beat * (0.3 + 0.5 * p)), 120 + Math.round(110 * beat));
    m.front.reset();
    if (m.pattern === 'rain' || m.pattern === 'pillars') {
      // A shadow (or the bulge of the ground) growing at its middle.
      const k = m.pattern === 'rain' ? 0.25 + 0.75 * p * p : 0.2 + 0.6 * p;
      fill(outline(m.front, m.shape, 0, k, m.seed), shade('void'), 130 + Math.round(110 * p));
    }
  }
  const middle = m.shape.kind === 'round' ? m.shape.at : anchorOf(m.shape), few = crowded(town);
  if (!few || m.index % 2 === 0) streamAt(s, town, `surtr-spark-${m.seed}`, 'sfb-spark' as RecipeName, few ? 5 : 12 + 14 * p, { foot: middle, seed: m.seed });
  if (m.pattern === 'rain' && !m.meteor && left <= r.meteor.flight + 0.02) {
    m.meteor = true;
    const { fall, slant, flight } = r.meteor, lands = m.at + m.duration;
    for (const name of ['sfb-meteor-under', 'sfb-meteor'] as const)
      burst(s, town, name, { foot: middle, visibleFrom: middle, dx: -slant, dy: -fall, angle: Math.atan2(fall, slant), seed: m.seed + 1, at: lands - flight, arc: 0, change: { speed: Math.hypot(fall, slant), life: flight } });
  }
  if (m.pattern === 'line' && m.index === 0 && !m.ran && left <= r.runner + 0.02) {
    m.ran = true;
    const boss = bossAfield(town);
    if (boss) {
      // From his feet to the far end of the line, along the way the marks were laid.
      const end = toward(boss.position, Math.atan2(m.shape.kind === 'round' ? m.shape.at.y - boss.position.y : 0, m.shape.kind === 'round' ? m.shape.at.x - boss.position.x : 1), 1.15 * 6),
        a = project(boss.position.x, boss.position.y), b = project(end.x, end.y);
      burst(s, town, 'sfb-runner', { foot: boss.position, visibleFrom: end, lift: 4, angle: Math.atan2(b.y - a.y, b.x - a.x), seed: m.seed + 3, at: m.at + m.duration - r.runner, change: { speed: Math.hypot(b.x - a.x, b.y - a.y) } });
    }
  }
}

// ---- The strikes ----
/** A Surtr strike in the study's look; false when today's look draws it. */
export function surtrStrike(s: WorldRendererState, town: Town, event: CombatEvent, seed: number): boolean {
  const pattern = patternOf(town, event);
  if (!pattern) return false;
  if (surtrFxRules.look === 'a') strikeA(s, town, pattern, shapeOf(event), event.at, seed);
  else strikeB(s, town, pattern, shapeOf(event), event.at, seed);
  return true;
}
const sized = (radius: number, k: number) => groundRadii(radius).rx * k;

function landA(s: WorldRendererState, town: Town, at: Point, radius: number, when: number, seed: number, heavy: number): void {
  const few = crowded(town), rx = sized(radius, 1);
  burst(s, town, 'slam-flash', { foot: at, seed, at: when, tones: [namedTone('limewash')], toneB: namedTone('limewash'), change: { size: rx * 0.95 } });
  burst(s, town, 'sfa-star', { foot: at, lift: 10 * heavy, seed: seed + 1, at: when, change: { size: 10 + rx * 0.35 } });
  burst(s, town, 'sfa-char', { foot: at, seed: seed + 2, at: when + 1 / 30, change: { size: rx * 0.85 } });
  const cracks = few ? 3 : radius > 1.5 ? 9 : 5, ry = sized(radius, 1) * 0.5;
  for (let i = 0; i < cracks; i++) {
    const a = ((i + hash01(seed, i, 0x5a1)) / cracks) * Math.PI * 2, reach = 0.5 + 0.35 * hash01(seed, i, 0x5a2),
      x = Math.cos(a) * rx * reach, y = Math.sin(a) * ry * reach;
    burst(s, town, 'sfa-crack', { foot: at, seed: seed + 10 + i, at: when + 1 / 30, angle: Math.atan2(y, x), change: { size: Math.hypot(x, y) } });
  }
  const masses = few ? 1 : Math.max(1, Math.round(heavy * 1.5));
  for (let i = 0; i < masses; i++) {
    const foot = i === 0 ? at : toward(at, (i / masses) * Math.PI * 2 + seed, radius * 0.5);
    for (const name of ['sfa-mass-under', 'sfa-mass'] as const) burst(s, town, name, { foot, seed: seed + 30 + i, at: when + 0.02, scale: Math.min(1.8, heavy) });
  }
  burst(s, town, 'sfa-chunk', { foot: at, seed: seed + 40, at: when, change: few ? { count: 2 } : heavy > 1.5 ? { count: 10, speed: [120, 200] } : undefined });
  if (!few || heavy > 1.5) burst(s, town, 'sfa-smoke', { foot: at, seed: seed + 50, at: when, scale: Math.min(2, heavy) });
}
function strikeA(s: WorldRendererState, town: Town, pattern: Pattern, shape: MarkShape, at: number, seed: number): void {
  switch (pattern) {
    case 'sweep':
      for (const [i, p] of spots(shape, 5, 0.72).entries()) landA(s, town, p, 0.85, at + Math.abs(i - 2) * 0.03, seed + i * 61, i === 2 ? 1.2 : 0.8);
      break;
    case 'line':
    case 'rain':
      landA(s, town, shape.kind === 'round' ? shape.at : spots(shape, 1)[0], shape.kind === 'round' ? shape.radius : 0.9, at, seed, 1);
      break;
    case 'pillars':
      landA(s, town, shape.kind === 'round' ? shape.at : spots(shape, 1)[0], shape.kind === 'round' ? shape.radius : 0.9, at, seed, 1.3);
      break;
    case 'eruption': {
      const middle = shape.kind === 'round' ? shape.at : spots(shape, 1)[0], radius = shape.kind === 'round' ? shape.radius : 3;
      landA(s, town, middle, radius, at, seed, 2.2);
      for (let i = 0, n = crowded(town) ? 3 : 6; i < n; ++i) landA(s, town, toward(middle, (i / n) * Math.PI * 2 + 0.3, radius * 0.6), 0.9, at + 0.05 + 0.03 * (i % 3), seed + 100 + i * 37, 1);
      break;
    }
  }
}

function column(s: WorldRendererState, town: Town, at: Point, when: number, seed: number, scale: number): void {
  for (const name of ['sfb-column-under', 'sfb-column'] as const) burst(s, town, name, { foot: at, seed, at: when, scale });
}
function landB(s: WorldRendererState, town: Town, at: Point, radius: number, when: number, seed: number, scale: number): void {
  const few = crowded(town);
  burst(s, town, 'slam-flash', { foot: at, seed, at: when, tones: [namedTone('glass')], toneB: namedTone('glass'), change: { size: sized(radius, 0.9) } });
  burst(s, town, 'slam-scar', { foot: at, seed: seed + 1, at: when + 1 / 30, tones: [namedTone('ash.shade')], toneB: namedTone('ash'), change: { size: sized(radius, 0.75) } });
  column(s, town, at, when, seed + 2, scale);
  burst(s, town, 'sfb-rock', { foot: at, seed: seed + 3, at: when, change: few ? { count: 1 } : undefined });
  burst(s, town, 'sfb-arc', { foot: at, seed: seed + 4, at: when + 0.03, scale: Math.max(1, radius), change: few ? { count: 5 } : undefined });
}
function strikeB(s: WorldRendererState, town: Town, pattern: Pattern, shape: MarkShape, at: number, seed: number): void {
  const few = crowded(town);
  switch (pattern) {
    case 'sweep': {
      // The fire fans across the arc from one edge to the other, as the blade passes, wedges flung on outward.
      const points = spots(shape, few ? 4 : 7, 0.75);
      for (const [i, p] of points.entries()) {
        const when = at - 0.06 + i * 0.03, out = shape.kind === 'sector' ? Math.atan2(p.y - shape.at.y, p.x - shape.at.x) : 0,
          a = project(p.x, p.y), b = project(p.x + Math.cos(out), p.y + Math.sin(out));
        burst(s, town, 'sfa-mass', { foot: p, seed: seed + i * 13, at: when, scale: 0.9 });
        burst(s, town, 'sfb-wedge', { foot: p, lift: 8, angle: Math.atan2(b.y - a.y, b.x - a.x), seed: seed + 200 + i, at: when });
        if (i % 2 === 0) burst(s, town, 'slam-scar', { foot: p, seed: seed + 300 + i, at: when + 0.03, tones: [namedTone('ash.shade')], toneB: namedTone('ash'), change: { size: sized(0.7, 0.75) } });
      }
      burst(s, town, 'sfb-arc', { foot: shape.kind === 'sector' ? shape.at : points[0], seed: seed + 400, at: at + 0.05, scale: 2.4 });
      break;
    }
    case 'line': {
      // The burning dies down the line in order: each mark's column a little after the one nearer him.
      const boss = bossAfield(town), d = boss ? distance(boss.position, shape.kind === 'round' ? shape.at : spots(shape, 1)[0]) : 0,
        step = Math.max(0, Math.round(d / 1.15) - 1);
      landB(s, town, shape.kind === 'round' ? shape.at : spots(shape, 1)[0], lineRadius, at + step * 0.025, seed, 0.9);
      break;
    }
    case 'rain':
      landB(s, town, shape.kind === 'round' ? shape.at : spots(shape, 1)[0], shape.kind === 'round' ? shape.radius : 0.9, at, seed, 1.1);
      break;
    case 'pillars':
      landB(s, town, shape.kind === 'round' ? shape.at : spots(shape, 1)[0], shape.kind === 'round' ? shape.radius : 0.9, at, seed, 1.6);
      break;
    case 'eruption': {
      const middle = shape.kind === 'round' ? shape.at : spots(shape, 1)[0], radius = shape.kind === 'round' ? shape.radius : 3;
      landB(s, town, middle, radius, at, seed, 2.4);
      for (let i = 0, n = few ? 4 : 8; i < n; ++i)
        column(s, town, toward(middle, (i / n) * Math.PI * 2 + 0.3, radius * 0.65), at + 0.05 + 0.04 * i, seed + 100 + i * 37, 1.4);
      break;
    }
  }
}
