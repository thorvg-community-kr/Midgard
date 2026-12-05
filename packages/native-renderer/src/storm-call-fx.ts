// The early bosses' storm call (`boss-storm.ts`), seen. Each mark is a dark storm-shadow disc on the ground with its
// true edge faint and a pale crackling edge closing in on its middle at an even pace, reaching it exactly as its bolt
// lands (the user, 2026-12-06: "a bit like playing a rhythm game"), small pale sparks jumping in it, and in its last
// drawings a thin leader flickering down from the sky. The bolt is the weather's own kind brought onto the mark, told
// apart from it and from the mages' gilt: thicker, a dark void rim round a rime-violet body and a pale rime core, two
// forks; one drawing of the sky flashing a pale rime, a scorched star that lies two seconds with rime creeping at its
// edge, clods and rime shards thrown. Flat two tones, no glow. Pictures only: every time and area is the engine's.
import { type CombatEvent, CombatCue } from '../../engine/src/combat-events';
import { distance, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { lit, shade } from '../../content/src/midgard-palette';
import { appendSmooth, cuesOf, groundRadii, onView, unit } from './combat-paint';
import { crowded } from './boss-held';
import { SceneNode, ShapeNode, type Rgb } from './paint';
import { burstAt } from './particles/particle-emitters';
import { ParticleTier, Priority, type Recipe } from './particles/particle-recipe';
import { recipes, type RecipeName } from './particles/particle-recipes';
import { appendStrip } from './vector-paint';
import type { WorldRendererState } from './world-renderer-state';

export const stormCallRules = {
  /** Seconds the bolt stands (whole, then thinning), the leader's last seconds before it, the sky's flash. */
  bolt: 0.14,
  leader: 0.2,
  flash: 0.05,
  /** Screen pixels: the bolt's rim, body and core at the top and at the ground. */
  rim: [30, 16] as const,
  body: [19, 10] as const,
  core: [7, 4] as const,
  /** The closing edge's width (share of the radius). */
  edge: 0.13,
};
const { Ground, Standing } = ParticleTier;
const stormRecipes = {
  /** The scorched star a bolt leaves. */
  'storm-scorch': {
    shape: 'stain', count: 1, lean: 1, life: [2, 2.3], motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 22,
    sizeCurve: 'pop', end: 1, tones: ['void.shade@225'], toneB: 'ash.shade@225', still: true, held: 3, layer: 0, tier: Ground,
    priority: Priority.Moment, cap: 24, fade: 'shrink',
  },
  /** Rime creeping out at the scorch's edge. */
  'storm-frost': {
    shape: 'crack', count: 1, lean: 1, life: [1.8, 2.2], motion: 'ease', speed: 0, spread: 0, align: 'spin', size: 16,
    sizeCurve: 'emerge', tones: ['rime'], toneB: 'rimeCrest', still: true, held: 3, layer: 1, tier: Ground,
    priority: Priority.Moment, cap: 120, fade: 'shrink',
  },
  /** One drawing of a flat pale star where it lands. */
  'storm-star': {
    shape: 'burst', count: 1, lean: 1, life: 0.07, motion: 'ease', speed: 0, spread: 0, align: 'upright', size: 16,
    sizeCurve: 'steady', tones: ['limewash'], toneB: 'rime', held: 2, layer: 2, tier: Standing,
    priority: Priority.Moment, cap: 24, fade: 'none',
  },
  /** Rime shards and clods thrown off. */
  'storm-shard': {
    shape: 'facet', count: 4, lean: 2, life: [0.8, 1.1], motion: 'ballistic', speed: [80, 140], spread: 1.7,
    direction: -Math.PI / 2, gravity: 360, drag: 0.4, ground: 'bounce', settle: 'mark', spin: [-6, 6], angle: [0, 3.1],
    align: 'spin', size: [2.2, 3.2], least: 3.5, sizeCurve: 'steady', tones: ['rime', 'rimeCrest'], toneB: 'void.shade', layer: 1,
    held: 2, tier: Standing, priority: Priority.Moment, cap: 80, fade: 'shrink', skipWithReducedMotion: true,
  },
  'storm-clod': {
    shape: 'rock', count: 3, lean: 1, life: [0.8, 1.1], motion: 'ballistic', speed: [70, 120], spread: 1.5,
    direction: -Math.PI / 2, gravity: 380, drag: 0.3, ground: 'bounce', settle: 'mark', spin: [-7, 7], align: 'spin',
    size: [2.4, 3.4], least: 4, sizeCurve: 'steady', tones: ['soil'], toneB: 'soil.shade', layer: 1, held: 2, tier: Standing,
    priority: Priority.Moment, cap: 60, fade: 'shrink', skipWithReducedMotion: true,
  },
} satisfies Record<string, Recipe>;
Object.assign(recipes, stormRecipes);
const burst = (s: WorldRendererState, town: Town, name: keyof typeof stormRecipes, b: Parameters<typeof burstAt>[3]) =>
  burstAt(s, town, name as RecipeName, b);

interface Mark {
  at: number;
  duration: number;
  middle: Point;
  radius: number;
  seed: number;
  node: SceneNode;
  disc: ShapeNode;
  rim: ShapeNode;
  edge: ShapeNode;
  sparks: ShapeNode;
  built: number;
}
interface Bolt {
  at: number;
  foot: Point;
  seed: number;
}
interface State {
  town: Town;
  next: bigint;
  marks: Mark[];
  bolts: Bolt[];
  /** Leaders and bolts, over everything. */
  sky: SceneNode;
}
const states = new WeakMap<WorldRendererState, State>();
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const paint = (node: ShapeNode, c: Rgb, a: number) => node.fill(c[0], c[1], c[2], a);
const onTwos = (t: number) => Math.floor(t * 30 + 1e-6) / 30;
/** The rime-violet of the thought's storm, its body. */
const violet = (): Rgb => mix(lit('rimeCrest'), lit('heather'), 0.55);
/** The seed of a mark and of the bolt that falls on it: from where it lies, so the leader is the bolt's own way. */
const seedAt = (p: Point): number => Math.floor(hash01(Math.round(p.x * 64), Math.round(p.y * 64), 0x5707) * 1e6);

/** A round on the ground's slant about the origin, `share` of `radius`, its edge broken by `crackle`. */
function appendRing(node: ShapeNode, radius: number, share: number, crackle: number, seed: number): ShapeNode {
  const { rx, ry } = groundRadii(radius * share), pts: number[] = [], n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, r = 1 + crackle * (hash01(seed, i, 0x57a1) - 0.5);
    pts.push(Math.cos(a) * rx * r, Math.sin(a) * ry * r);
  }
  return appendSmooth(node, pts, [], 1);
}

/** Reads the storm call's cues, draws its marks over the ground (hiding the generic mark under each) and its bolts. */
export function updateStormCallFx(s: WorldRendererState, town: Town, hide: readonly { at: number; center: Point; node: SceneNode }[]): void {
  let state = states.get(s);
  if (!state || state.town !== town) {
    if (state) {
      for (const m of state.marks) s.combatGround.remove(m.node);
      s.combat.remove(state.sky);
    }
    state = { town, next: 0n, marks: [], bolts: [], sky: new SceneNode() };
    states.set(s, state);
  }
  const now = town.clock();
  for (const event of cuesOf(town)) {
    if (event.serial < state.next) continue;
    state.next = event.serial + 1n;
    if (event.text !== 'boss:storm' || !onView(s, event.position, 300)) continue;
    if (event.cue === CombatCue.Telegraph && event.radius > 0 && now - event.at <= event.duration) addMark(s, state, event);
    else if (event.cue === CombatCue.Slam && now - event.at < 0.3) strike(s, town, state, event);
  }
  if (!s.combat.children.includes(state.sky)) s.combat.add(state.sky);
  state.sky.children.slice().forEach((c) => state.sky.remove(c));
  state.marks = state.marks.filter((m) => {
    const age = now - m.at;
    if (age > m.duration + 0.02 || age < -0.5) {
      s.combatGround.remove(m.node);
      return false;
    }
    for (const h of hide) if (Math.abs(h.at - m.at) < 1e-6 && distance(h.center, m.middle) < 0.2) h.node.opacity(0);
    if (!s.combatGround.children.includes(m.node)) s.combatGround.add(m.node);
    const a = project(m.middle.x, m.middle.y);
    m.node.transform([1, 0, a.x, 0, 1, a.y, 0, 0, 1]);
    drawMark(m, onTwos(Math.max(0, age)));
    // The leader flickers down from the sky in its last drawings, on every other drawing.
    const left = m.duration - age, drawing = Math.round(age * 30);
    if (left <= stormCallRules.leader && drawing % 2 === 0) drawBolt(s, state!.sky, m.middle, m.seed, 1 - left / stormCallRules.leader, true);
    return true;
  });
  state.bolts = state.bolts.filter((b) => {
    const age = now - b.at;
    if (age > stormCallRules.bolt || age < -0.05) return false;
    drawBolt(s, state!.sky, b.foot, b.seed, 1, false, age);
    if (age < stormCallRules.flash && !s.reducedMotion) flashSky(s, state!.sky);
    return true;
  });
}
function addMark(s: WorldRendererState, state: State, event: CombatEvent): void {
  const middle = event.mark?.kind === 'round' ? event.mark.at : event.position, radius = event.mark?.kind === 'round' ? event.mark.radius : event.radius,
    node = new SceneNode(), disc = new ShapeNode(), rim = new ShapeNode(), edge = new ShapeNode().fillRule('evenOdd'), sparks = new ShapeNode();
  node.add(disc).add(rim).add(edge).add(sparks);
  s.combatGround.add(node);
  state.marks.push({ at: event.at, duration: Math.max(0.2, event.duration), middle: { ...middle }, radius, seed: seedAt(middle), node, disc, rim, edge, sparks, built: -1 });
}
/** The disc darkening as it fills, its true edge in faint rime, the pale edge closing on its middle, sparks in it. */
function drawMark(m: Mark, held: number): void {
  const drawing = Math.round(held * 30);
  if (m.built === drawing) return;
  m.built = drawing;
  const p = unit(held / m.duration), open = unit(held / 0.1), r = stormCallRules, seed = m.seed + drawing * 7;
  // No dark disc (the user, 2026-12-06: "the black indicator is not needed; the pattern is good, and the black trace
  // after it too"): the mark is its rime rim, the closing edge and the sparks; the scorch comes with the bolt.
  m.disc.reset();
  // The true edge: a thin band of faint rime round the whole disc, so the player sees what to leave.
  const rim = m.rim.reset().fillRule('evenOdd');
  appendRing(rim, m.radius, open, 0.05, m.seed);
  appendRing(rim, m.radius, open * 0.94, 0.05, m.seed);
  paint(rim, lit('rimeCrest'), 150);
  // The closing edge: from the rim to the middle at an even pace, crackling a new way each drawing.
  const outer = 1 - p, inner = Math.max(0, outer - r.edge);
  m.edge.reset();
  if (outer > 0.02) {
    appendRing(m.edge, m.radius, outer, 0.28, seed);
    if (inner > 0.02) appendRing(m.edge, m.radius, inner, 0.2, seed + 3);
    paint(m.edge, mix(lit('rime'), lit('limewash'), 0.5), 245);
  }
  // A few small sparks jumping inside it.
  m.sparks.reset();
  const { rx, ry } = groundRadii(m.radius);
  for (let i = 0; i < 3; i++) {
    const a = hash01(seed, i, 0x5b1) * Math.PI * 2, d = 0.2 + 0.6 * hash01(seed, i, 0x5b2), x = Math.cos(a) * rx * d, y = Math.sin(a) * ry * d, k = 1.4;
    m.sparks.moveTo(x, y - k * 1.8).lineTo(x + k, y).lineTo(x, y + k * 1.8).lineTo(x - k, y).close();
  }
  paint(m.sparks, lit('rime'), 230);
}
/** The bolt's angular way from above the view to `foot` (world pixels), with two forks, the same for a seed. */
function boltWay(s: WorldRendererState, foot: Point, seed: number): { main: Point[]; forks: Point[][] } {
  const pixel = 1 / s.view.zoom, top = s.view.y - s.viewHeight / 2 / s.view.zoom - 60 * pixel,
    start = { x: foot.x + (hash01(seed, 1, 0x5c0) - 0.5) * 120 * pixel, y: top }, steps = 11, reach = foot.y - top,
    main: Point[] = [start];
  for (let i = 1; i < steps; i++) {
    const t = i / steps, side = (i % 2 ? 1 : -1) * (0.5 + hash01(seed, i, 0x5c1)) * 26 * pixel;
    main.push({ x: start.x + (foot.x - start.x) * t + side * (1 - t * 0.7), y: top + reach * t });
  }
  main.push({ ...foot });
  const forks = [0, 1].map((k) => {
    const from = main[3 + Math.floor(hash01(seed, k, 0x5c2) * 5)], side = k ? 1 : -1, fork = [from];
    for (let i = 1; i <= 4; i++) {
      const last = fork[fork.length - 1];
      fork.push({ x: last.x + side * (12 + 16 * hash01(seed, k * 8 + i, 0x5c3)) * pixel, y: last.y + (20 + 14 * hash01(seed, k * 8 + i, 0x5c4)) * pixel });
    }
    return fork;
  });
  return { main, forks };
}
/** Draws the bolt onto `foot`: whole for a drawing, then thinner; or its leader, the top `reach` share, thin and pale. */
function drawBolt(s: WorldRendererState, sky: SceneNode, at: Point, seed: number, reach: number, leader: boolean, age = 0): void {
  const pixel = 1 / s.view.zoom, foot = project(at.x, at.y), { main, forks } = boltWay(s, foot, seed), r = stormCallRules;
  if (leader) {
    const n = Math.max(2, Math.ceil(main.length * reach)), part = main.slice(0, n), node = new ShapeNode();
    appendStrip(node, part, 2.4 * pixel, 1.2 * pixel);
    paint(node, lit('rime'), 220);
    sky.add(node);
    return;
  }
  const thin = s.reducedMotion ? 1 : age < 1 / 30 ? 1 : 0.6, alpha = age < 2 / 30 ? 255 : 200;
  const rim = new ShapeNode(), body = new ShapeNode(), core = new ShapeNode();
  appendStrip(rim, main, r.rim[0] * thin * pixel, r.rim[1] * pixel);
  appendStrip(body, main, r.body[0] * thin * pixel, r.body[1] * pixel);
  appendStrip(core, main, r.core[0] * thin * pixel, r.core[1] * pixel);
  for (const fork of forks) {
    appendStrip(rim, fork, 11 * thin * pixel, 1.5 * pixel);
    appendStrip(body, fork, 7 * thin * pixel, pixel);
    appendStrip(core, fork, 2.6 * thin * pixel, 0.5 * pixel);
  }
  paint(rim, shade('void'), alpha);
  paint(body, violet(), alpha);
  paint(core, mix(lit('rime'), lit('limewash'), 0.6), alpha);
  sky.add(rim).add(body).add(core);
}
/** One drawing of the whole view flashing a pale rime, the storm's own sky flash, small. */
function flashSky(s: WorldRendererState, sky: SceneNode): void {
  const w = s.viewWidth / s.view.zoom, h = s.viewHeight / s.view.zoom, sheet = new ShapeNode().appendRect(s.view.x - w / 2, s.view.y - h / 2, w, h);
  paint(sheet, mix(lit('rime'), lit('heather'), 0.2), 46);
  sky.add(sheet);
}
/** A bolt lands: it stands a moment, and the ground is scorched and thrown. */
function strike(s: WorldRendererState, town: Town, state: State, event: CombatEvent): void {
  const foot = event.mark?.kind === 'round' ? event.mark.at : event.position, radius = event.mark?.kind === 'round' ? event.mark.radius : event.radius,
    seed = seedAt(foot), at = event.at, few = crowded(town), { rx, ry } = groundRadii(radius);
  state.bolts.push({ at, foot: { ...foot }, seed });
  burst(s, town, 'storm-star', { foot, lift: 6, seed, at, change: { size: 10 + rx * 0.3 } });
  burst(s, town, 'storm-scorch', { foot, seed: seed + 1, at: at + 1 / 30, change: { size: rx * 0.7 } });
  for (let i = 0, n = few ? 3 : 6; i < n; i++) {
    const a = ((i + hash01(seed, i, 0x5d1)) / n) * Math.PI * 2, x = Math.cos(a) * rx * 0.55, y = Math.sin(a) * ry * 0.55;
    burst(s, town, 'storm-frost', { foot, seed: seed + 10 + i, at: at + 0.05, angle: Math.atan2(y, x), change: { size: Math.hypot(x, y) } });
  }
  burst(s, town, 'storm-shard', { foot, seed: seed + 30, at, change: few ? { count: 2 } : undefined });
  if (!few) burst(s, town, 'storm-clod', { foot, seed: seed + 31, at });
}
