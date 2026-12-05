// A campfire or a torch is a light of its own: it opens the night's darkness round it with its soft disc, and what
// stands within its reach casts a shadow away from it on the ground, in the day shadows' flat tone. Each shadow is the
// thing's foot and that foot pushed out along the rays from the flame by the thing's height (short close to the fire,
// longer farther out, out to the edge of the light where something is taller than the flame), one shape a fire whose
// fill fades toward the light's edge. Nothing beyond a light's reach changes, and
// by day a fire changes nothing. The idea of finding a light's shadows from what stands in its reach, worked in the
// light's own unsquashed frame, comes from "GameJam-ThorVG-Dungeon" (thorvg-community-kr, MIT licence, src/vision.ts
// and src/render.ts), itself after https://ncase.me/sight-and-light/.
import { project, type Point } from '../../engine/src/geometry';
import { Structure } from '../../engine/src/building-catalog';
import * as mining from '../../engine/src/mining';
import type { Town } from '../../engine/src/town';
import { SceneNode, ShapeNode, type Gradient } from './paint';
import { Flicker } from './light-flicker';
import { treeAt, treeCrown, TreeKind } from './tree-painter';
import { peakAt } from './mountain-peaks';
import { hull, shadowRules } from './cast-shadows';
import { viewRect } from './world-depth';
import type { Pool, WorldRendererState } from './world-renderer-state';
import type { Rect } from '../../native-ui/src/types';

export const fireLightRules = {
  /** Off since 2026-12-06 (the user: a fire's shadows lay on the wrong faces of the drawn forms; "rather remove
   * them"): a fire only lights; nothing casts a shadow away from it. */
  shadows: false,
  /** How high the flame stands over the ground, in world pixels: a campfire low, a torch on its pole. */
  height: { fire: 12, flame: 22 },
  /** How much of a tree's canopy half width stands on the ground and blocks the light. */
  canopy: 0.45,
  /** How dark a fire's shadows are at the fire, at full night (the day shadows' tone). */
  alpha: 0.55,
  /** How far past the light's reach a shadow is drawn before the falloff has taken it all. */
  beyond: 1.1,
};
/** A closed outline on the ground, in screen pixels, its middle, and how high what stands on it rises. */
export interface Occluder {
  outline: Point[];
  middle: Point;
  height: number;
}
const ellipse = (c: Point, rx: number, ry: number, height: number, n = 8): Occluder => ({
  middle: c,
  height,
  outline: Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i / n) * 2 * Math.PI) * rx, y: c.y + Math.sin((i / n) * 2 * Math.PI) * ry })),
});
/** Nothing small and lit stands in its own light: fires and torches. */
const lights = new Set([Structure.Campfire, Structure.Torch]);

/** What stands on the ground within `reach` screen pixels of a light at `at`. */
function occludersNear(s: WorldRendererState, town: Town, at: Point, reach: number): Occluder[] {
  const map = town.map(),
    out: Occluder[] = [],
    tx = (at.x / 32 + at.y / 16) / 2,
    ty = (at.y / 16 - at.x / 32) / 2,
    span = Math.ceil(reach / 32) + 2,
    near = (p: Point, r: number) => Math.abs(p.x - at.x) < reach + r && Math.abs(p.y - at.y) < reach + r;
  for (let y = Math.floor(ty - span); y <= ty + span; y++)
    for (let x = Math.floor(tx - span); x <= tx + span; x++) {
      if (!map.inside(x, y)) continue;
      const tile = map.at(x, y);
      for (let i = 0; i < tile.trees; i++) {
        const tree = treeAt(map, x, y, i),
          foot = project(tree.foot.x, tree.foot.y),
          r = tree.kind === TreeKind.Snag ? 2.4 * tree.size : treeCrown(tree).halfWidth * fireLightRules.canopy;
        if (near(foot, r)) out.push(ellipse(foot, r, r * 0.5, treeCrown(tree).height));
      }
      if (mining.deposit(map, x, y)) {
        const p = mining.position(x, y),
          foot = project(p.x, p.y);
        if (near(foot, 10)) out.push(ellipse(foot, 9, 4, 10));
      }
      const peak = peakAt(map, x, y);
      if (peak) {
        const foot = project(peak.foot.x, peak.foot.y);
        if (near(foot, peak.half)) out.push(ellipse({ x: foot.x, y: foot.y + peak.drop * 0.2 }, peak.half * 0.9, peak.drop * 0.8 + peak.half * 0.12, peak.height, 12));
      }
    }
  for (const b of town.buildings()) {
    if (lights.has(b.kind)) continue;
    const outline = b.footprint().corners().map((p) => project(p.x, p.y)),
      middle = project(b.center.x, b.center.y);
    if (!outline.some((p) => near(p, 0)) && !near(middle, 64)) continue;
    const visual = s.visuals.get(b.id),
      back = Math.min(...outline.map((p) => p.y)),
      top = visual ? project(b.corner().x, b.corner().y).y - visual.layout.originY : back - 30;
    out.push({ outline, middle, height: Math.max(6, back - top) });
  }
  return out;
}
/** Whether the frame's middle (the light) lies inside a closed outline. */
function inside(points: readonly Point[]): boolean {
  let within = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if (a.y > 0 !== b.y > 0 && 0 < ((b.x - a.x) * (0 - a.y)) / (b.y - a.y) + a.x) within = !within;
  }
  return within;
}
/**
 * The shadows a light at `at` (its flame `flame` pixels up) casts within `radius`, as closed outlines in world
 * pixels, x and y pairs. Worked in the light's frame, the ground unsquashed (y divided by `squash`): each thing's foot
 * and its foot pushed along the rays by its height over the flame's, as one hull.
 */
export function fireShadows(at: Point, squash: number, radius: number, flame: number, occluders: readonly Occluder[]): number[][] {
  const out: number[][] = [],
    far = radius * fireLightRules.beyond;
  for (const o of occluders) {
    const points = o.outline.map((p) => ({ x: p.x - at.x, y: (p.y - at.y) / squash }));
    // A light standing inside an outline is not shut in by it.
    if (inside(points)) continue;
    if (Math.min(...points.map((p) => Math.hypot(p.x, p.y))) > radius) continue;
    // Taller than the flame: its shadow runs out of the light. Lower: as long as similar triangles make it.
    const stretch = o.height >= flame ? Infinity : o.height / (flame - o.height),
      ring: number[] = [];
    for (const p of points) {
      const d = Math.hypot(p.x, p.y) || 1e-6,
        reach = Math.max(d, Math.min(far, d * (1 + stretch)));
      ring.push(p.x, p.y, (p.x / d) * reach, (p.y / d) * reach);
    }
    const shadow = hull(ring),
      world: number[] = [];
    for (let i = 0; i < shadow.length; i += 2) world.push(at.x + shadow[i], at.y + shadow[i + 1] * squash);
    out.push(world);
  }
  return out;
}
/** How far a light's shadows and its keeping off the sun's show: whole near the fire, gone at its edge. */
function falloff(radius: number): Gradient {
  return {
    type: 'radial',
    coordinates: [0, 0, radius, 0, 0, 0],
    stops: [
      { offset: 0, color: [255, 255, 255, 255] },
      { offset: 0.45, color: [255, 255, 255, 230] },
      { offset: 0.8, color: [255, 255, 255, 90] },
      { offset: 1, color: [255, 255, 255, 0] },
    ],
  };
}
/** A light's disc of falloff on the ground, for masks: its own frame squashed onto the ground at its middle. */
const disc = (pool: Pool): ShapeNode =>
  new ShapeNode()
    .appendCircle(0, 0, pool.rx, pool.rx)
    .fillGradient(falloff(pool.rx))
    .transform([1, 0, pool.center.x, 0, pool.ry / pool.rx, pool.center.y, 0, 0, 1]);

/** What the renderer keeps of the fires' own shadows. */
export interface FireShadows {
  /** Every fire's shadow outlines, by its pool, and what stood round it when they were found. */
  cut: WeakMap<Pool, { key: string; shadows: number[][] }>;
  /** The fires drawn now, by their pools in order, each one shape of its shadows faded toward its light's edge. */
  shown: Pool[];
  shapes: { shape: ShapeNode; pool: Pool }[];
  /** The day shadows' layer goes through `gate` while fires show at dusk: their discs keep the sun's shadows off. */
  gate: SceneNode;
  holes: SceneNode;
  gated: boolean;
  /** How dark the shadows were last filled, in steps. */
  dark: number;
  /** Bumped whenever a fire's shadows were cut again. */
  revision: number;
  drawn: number;
}
const states = new WeakMap<WorldRendererState, FireShadows>();
function stateOf(s: WorldRendererState): FireShadows {
  let state = states.get(s);
  if (!state) {
    const holes = new SceneNode();
    state = { cut: new WeakMap(), shown: [], shapes: [], gate: new SceneNode().mask(holes, 'inverseAlpha'), holes, gated: false, dark: -1, revision: 0, drawn: -1 };
    states.set(s, state);
  }
  return state;
}
/**
 * A fire's shadows darkened by `dark` (0 to 1), whole near the fire and gone at its light's edge: the fill carries the
 * falloff, so no layer or mask is composited for it.
 */
function shade(shape: ShapeNode, pool: Pool, dark: number): void {
  const [r, g, b] = shadowRules.ink,
    a = (k: number) => Math.round(255 * fireLightRules.alpha * dark * k);
  shape.fillGradient({
    type: 'radial',
    coordinates: [0, 0, pool.rx, 0, 0, 0],
    stops: [
      { offset: 0, color: [r, g, b, a(1)] },
      { offset: 0.45, color: [r, g, b, a(0.9)] },
      { offset: 0.8, color: [r, g, b, a(0.35)] },
      { offset: 1, color: [r, g, b, 0] },
    ],
  });
}
const fires = (s: WorldRendererState) => s.pools.filter((p) => p.flicker === Flicker.Fire || p.flicker === Flicker.Flame);
/**
 * Finds again what each fire's light falls on, for the fires whose surroundings changed: run after the darkness is
 * built and whenever a tree or rock changed. Returns how many fires were cut again.
 */
export function occludeFires(s: WorldRendererState, town: Town): number {
  const state = stateOf(s);
  let cut = 0;
  for (const pool of fires(s)) {
    const occluders = fireLightRules.shadows ? occludersNear(s, town, pool.center, pool.rx) : [],
      key = occluders.map((o) => `${Math.round(o.middle.x)},${Math.round(o.middle.y)},${o.outline.length},${Math.round(o.height)}`).join(';');
    if (state.cut.get(pool)?.key === key) continue;
    const flame = pool.flicker === Flicker.Fire ? fireLightRules.height.fire : fireLightRules.height.flame;
    state.cut.set(pool, { key, shadows: fireShadows(pool.center, pool.ry / pool.rx, pool.rx, flame, occluders) });
    cut++;
  }
  if (cut) state.revision++;
  return cut;
}
const inView = (view: Rect, pool: Pool) =>
  pool.center.x + pool.rx * 1.2 > view.x && pool.center.x - pool.rx * 1.2 < view.x + view.w &&
  pool.center.y + pool.ry * 1.2 > view.y && pool.center.y - pool.ry * 1.2 < view.y + view.h;
/**
 * Each frame: the fires in view and how deep the night is decide what shows. The fires' shadows are drawn again only
 * when the fires in view or their shadows changed; their darkness follows the night. While the sun's shadows still
 * show (dusk, dawn), its shadows give way inside each fire's light.
 */
export function lightFires(s: WorldRendererState, night: number): void {
  const state = stateOf(s),
    view = viewRect(s),
    shown = night > 0.002 && !s.editorView ? fires(s).filter((p) => inView(view, p) && state.cut.has(p)) : [],
    // In steps, so a slow dusk fills the shadows again only now and then.
    dark = Math.round(Math.min(1, night) * 32),
    changed = shown.length !== state.shown.length || shown.some((p, i) => p !== state.shown[i]) || state.drawn !== state.revision;
  if (changed) {
    state.shown = shown;
    state.drawn = state.revision;
    s.fireShadows.remove();
    state.holes.remove();
    state.shapes = [];
    for (const pool of shown) {
      const q = pool.ry / pool.rx,
        shape = new ShapeNode().transform([1, 0, pool.center.x, 0, q, pool.center.y, 0, 0, 1]);
      // Its outlines in the light's own frame, so its falloff is round there and an ellipse on the ground.
      for (const shadow of state.cut.get(pool)!.shadows) {
        shape.moveTo(shadow[0] - pool.center.x, (shadow[1] - pool.center.y) / q);
        for (let i = 2; i < shadow.length; i += 2) shape.lineTo(shadow[i] - pool.center.x, (shadow[i + 1] - pool.center.y) / q);
        shape.close();
      }
      if (shape.commands.length) {
        shade(shape, pool, dark / 32);
        s.fireShadows.add(shape);
        state.shapes.push({ shape, pool });
      }
      state.holes.add(disc(pool));
    }
    state.dark = dark;
    state.holes.opacity(Math.min(255, dark * 8));
  } else if (dark !== state.dark) {
    state.dark = dark;
    for (const { shape, pool } of state.shapes) shade(shape, pool, dark / 32);
    // The sun's shadows give way only as much as the fire's own light has taken over from the day's.
    state.holes.opacity(Math.min(255, dark * 8));
  }
  // The sun's shadows go through the gate only while both show: the gate's mask costs a pass of its own.
  const gate = shown.length > 0 && s.castShadows.alpha > 0;
  if (gate !== state.gated) {
    state.gated = gate;
    const list = s.world.children,
      at = list.indexOf(gate ? s.shadows : state.gate);
    if (at >= 0) {
      if (gate) state.gate.children = [s.shadows];
      s.world.children = list.map((child, i) => (i === at ? (gate ? state.gate : s.shadows) : child));
      if (!gate) state.gate.children = [];
    }
  }
}
/** Forgets the fires' shadows of a map no longer drawn. */
export function clearFires(s: WorldRendererState): void {
  const state = states.get(s);
  if (!state) return;
  state.cut = new WeakMap();
  state.shown = [];
  state.shapes = [];
  s.fireShadows.remove();
  state.holes.remove();
  state.drawn = -1;
}
