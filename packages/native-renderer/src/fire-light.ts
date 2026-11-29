// At night a campfire or a torch opens the darkness round it, and what stands between it and the ground keeps its
// light off: buildings by their walls' foot, tree trunks and the feet of their canopies, rocks and the feet of peaks.
// The lit ground is a polygon found by casting rays from the fire at every corner of what blocks it, plus an even
// ring of rays for the round edge, after "GameJam-ThorVG-Dungeon" (thorvg-community-kr, MIT licence, src/vision.ts),
// itself after https://ncase.me/sight-and-light/. It is worked in the fire's own frame, the ground unsquashed (as
// the light's soft disc is drawn), and filled with that disc's falloff. Its shadows' edges are two flat bands, not a
// blur: the light round slimmer occluders at half strength over the light round the whole ones.
import { project, type Point } from '../../engine/src/geometry';
import { Structure } from '../../engine/src/building-catalog';
import * as mining from '../../engine/src/mining';
import type { Town } from '../../engine/src/town';
import { SceneNode, ShapeNode, type Gradient } from './paint';
import { Flicker } from './light-flicker';
import { treeAt, treeCrown, TreeKind } from './tree-painter';
import { peakAt } from './mountain-peaks';
import { hull } from './cast-shadows';
import type { Pool, WorldRendererState } from './world-renderer-state';

export const fireLightRules = {
  /** Rays at even angles for the light's round edge. */
  arc: 32,
  /** The rays beside each corner, in radians. */
  beside: 1e-4,
  /** How much of each occluder the soft band's light goes round. */
  soft: 0.55,
  /** How much of a tree's canopy half width stands on the ground and blocks the light. */
  canopy: 0.45,
};
/** A closed outline on the ground, in screen pixels, its middle, and how high what stands on it rises. */
interface Occluder {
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
/** Where a ray from the light's middle at `angle` first meets an edge, within `radius`. */
function castRay(angle: number, edges: Float64Array, count: number, radius: number): number {
  const rx = Math.cos(angle),
    ry = Math.sin(angle);
  let nearest = radius;
  for (let i = 0; i < count; i++) {
    const ax = edges[4 * i], ay = edges[4 * i + 1], sx = edges[4 * i + 2] - ax, sy = edges[4 * i + 3] - ay,
      d = rx * sy - ry * sx;
    if (d === 0) continue;
    const along = (ax * sy - ay * sx) / d,
      on = (ax * ry - ay * rx) / d;
    if (along >= 0 && along < nearest && on >= -1e-9 && on <= 1 + 1e-9) nearest = along;
  }
  return nearest;
}
/**
 * The ground a light lights, as a polygon about its middle in its own frame (x as on screen, y divided by
 * `squash`), round `occluders` drawn `scale` of their size about their middles.
 */
export function litPolygon(at: Point, squash: number, radius: number, occluders: readonly Occluder[], scale = 1): number[] {
  const local = (p: Point, o: Occluder) => ({
    x: o.middle.x + (p.x - o.middle.x) * scale - at.x,
    y: (o.middle.y + (p.y - o.middle.y) * scale - at.y) / squash,
  });
  const edges: number[] = [],
    angles: number[] = [];
  for (let i = 0; i < fireLightRules.arc; i++) angles.push(-Math.PI + (2 * Math.PI * i) / fireLightRules.arc);
  for (const o of occluders) {
    const points = o.outline.map((p) => local(p, o));
    // A light standing inside an outline is not shut in by it.
    if (inside(points)) continue;
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length];
      edges.push(p.x, p.y, q.x, q.y);
      if (Math.hypot(p.x, p.y) <= radius) {
        const a = Math.atan2(p.y, p.x);
        angles.push(a - fireLightRules.beside, a, a + fireLightRules.beside);
      }
    });
  }
  const packed = Float64Array.from(edges),
    count = edges.length / 4,
    out: number[] = [];
  angles.sort((a, b) => a - b);
  for (const a of angles) {
    const d = castRay(a, packed, count, radius);
    out.push(Math.cos(a) * d, Math.sin(a) * d);
  }
  return out;
}
/**
 * What stands in a light is lit up its side, as it is drawn: each occluder's outline and that outline raised by
 * its height, in the light's frame, as one hull each.
 */
function bodies(at: Point, squash: number, radius: number, occluders: readonly Occluder[]): number[][] {
  const out: number[][] = [];
  for (const o of occluders) {
    const ring: number[] = [];
    for (const p of o.outline) ring.push(p.x - at.x, (p.y - at.y) / squash, p.x - at.x, (p.y - o.height - at.y) / squash);
    // Only what the light reaches.
    if (Math.hypot(o.middle.x - at.x, (o.middle.y - at.y) / squash) > radius * 1.2) continue;
    out.push(hull(ring));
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
function trace(shape: ShapeNode, polygon: readonly number[], dy = 0, fresh = true): ShapeNode {
  if (fresh) shape.reset();
  if (polygon.length < 6) return shape;
  shape.moveTo(polygon[0], polygon[1] + dy);
  for (let i = 2; i < polygon.length; i += 2) shape.lineTo(polygon[i], polygon[i + 1] + dy);
  return shape.close();
}
/** A light's falloff at `share` of its strength (`softDisc`'s stops). */
function falloff(radius: number, alpha: number): Gradient {
  const a = (k: number) => Math.trunc(alpha * k);
  return {
    type: 'radial',
    coordinates: [0, 0, radius, 0, 0, 0],
    stops: [
      { offset: 0, color: [255, 255, 255, a(1)] },
      { offset: 0.3, color: [255, 255, 255, a(0.55)] },
      { offset: 0.65, color: [255, 255, 255, a(0.18)] },
      { offset: 1, color: [255, 255, 255, 0] },
    ],
  };
}
/** What each fire was last cut for: the occluders round it, so it is cut again only when they change. */
const cuts = new WeakMap<Pool, string>();
/**
 * Cuts each fire's and torch's light round what stands near it. Run after the darkness is built and whenever what
 * stands may have changed (a building raised, a tree felled); a light whose surroundings are as they were is left.
 */
export function occludeFires(s: WorldRendererState, town: Town): number {
  const lit = s.darkVeil?.masking?.paint;
  if (!(lit instanceof SceneNode)) return 0;
  let cut = 0;
  for (const pool of s.pools) {
    if (pool.flicker !== Flicker.Fire && pool.flicker !== Flicker.Flame) continue;
    if (!pool.hole) continue;
    const squash = pool.ry / pool.rx,
      occluders = occludersNear(s, town, pool.center, pool.rx),
      key = occluders.map((o) => `${Math.round(o.middle.x)},${Math.round(o.middle.y)},${o.outline.length}`).join(';');
    // A hole built afresh with the darkness is always cut; else only when what stands round it changed.
    if (pool.hole instanceof SceneNode && cuts.get(pool) === key) continue;
    cuts.set(pool, key);
    cut++;
    const whole = litPolygon(pool.center, squash, pool.rx, occluders),
      soft = litPolygon(pool.center, squash, pool.rx, occluders, fireLightRules.soft),
      // Two bands that lay over each other to the plain hole's strength where both light the ground.
      plain = (pool.hole instanceof ShapeNode ? pool.hole.gradient?.stops[0].color[3] : undefined) ?? 190,
      band = 255 * (1 - Math.sqrt(1 - plain / 255)),
      sides = new ShapeNode(),
      hole = new SceneNode()
        .add(trace(new ShapeNode(), soft).fillGradient(falloff(pool.rx, band)))
        .add(trace(new ShapeNode(), whole).fillGradient(falloff(pool.rx, band)));
    // The sides of what stands in it, facing the fire or not, keep the light they had: it falls on walls, not past them.
    for (const body of bodies(pool.center, squash, pool.rx, occluders)) trace(sides, body, 0, false);
    if (sides.commands.length) hole.add(sides.fillGradient(falloff(pool.rx, band)));
    hole.transform(pool.hole.matrix).opacity(pool.hole.alpha);
    const index = lit.children.indexOf(pool.hole);
    if (index >= 0) lit.children = lit.children.map((child, i) => (i === index ? hole : child));
    else lit.add(hole);
    pool.hole = hole;
    // The warm tint and a campfire's glow on the ground keep to the lit ground too.
    if (pool.tint instanceof ShapeNode) trace(pool.tint, whole, (pool.ry * 0.25) / squash);
    const glowDisc = pool.flicker === Flicker.Fire && pool.glow instanceof SceneNode ? pool.glow.children[0] : undefined;
    if (glowDisc instanceof ShapeNode) trace(glowDisc, whole);
  }
  return cut;
}
