// The shadows of what is built or stands as a landmark: buildings, the places of the thought, the skull hill, the
// volcano, the wreath's pieces on the water and the great branch over it. Rebuilt with the objects; rows here are
// only for culling (shadows lie under everything that stands, so they keep no depth order).
import { litClimate } from './evening-light';
import { Footprint, project, type Point } from '../../engine/src/geometry';
import { Structure } from '../../engine/src/building-catalog';
import { DungeonKind, isWater } from '../../engine/src/world-types';
import type { WorldMap } from '../../engine/src/world-map';
import { Rings } from './outline-rings';
import { fieldRegion } from './field-contour';
import { boughGrowth, worldTreeFoot } from '../../engine/src/world-tree-bough';
import type { Town } from '../../engine/src/town';
import { identity, SceneNode, ShapeNode, type Matrix } from './paint';
import { blockShadow, branchMatrix, castRow, limbShadow, moundShadow, shadowRules, showShadows, sunlight, type Caster } from './cast-shadows';
import { builds, type WorldRendererState } from './world-renderer-state';
import { outcropShapes, skullSite, skullWidth } from './first-land-scenery';
import { viewRect, volcanoFootprint } from './world-depth';
import { volcanoHeight } from './volcano-painter';
import { wreathOutlines } from './world-wreath';
import { branchPlan, paintBranchSilhouette } from './world-tree';
import { shapesBounds } from './world-trees';

/** Small things that are mostly a flame or a pole cast none of their own. */
const castless = new Set([Structure.Campfire, Structure.Torch]);
/** How tall a place of the thought stands over its two tiles. */
const gateHeight = 64;
const skulls = new Map<string, { half: number; tall: number }>();
/** The great branch's silhouette, kept while the leaves it wears stay the same. */
const branches = new WeakMap<WorldRendererState, { key: string; node: SceneNode; holder: SceneNode; base: Point }>();

const rowAt = (at: Point) => Math.max(0, Math.floor(at.x + at.y));
export function castStanding(s: WorldRendererState, town: Town): void {
  const map = town.map(),
    rows = new Map<number, Caster[]>(),
    put = (at: Point, caster: Caster) => {
      const row = rowAt(at);
      rows.set(row, [...(rows.get(row) ?? []), caster]);
    };
  for (const b of town.buildings()) {
    const visual = s.visuals.get(b.id);
    if (!visual || !b.built() || castless.has(b.kind) || !builds(s, Math.floor(b.center.x), Math.floor(b.center.y))) continue;
    // Its height over the middle of its foot, up to the top of its picture.
    const corners = b.footprint().corners(),
      foot = project(b.center.x, b.center.y).y,
      anchor = project(b.corner().x, b.corner().y),
      top = anchor.y - visual.layout.originY;
    put(b.center, blockShadow(corners, Math.max(8, (foot - top) * 0.85)));
  }
  for (const site of map.dungeons()) {
    if (site.kind === DungeonKind.Return || site.retired || !(site.discovered || s.mistLifted) || !builds(s, site.origin.x, site.origin.y)) continue;
    const middle = { x: site.origin.x + 1, y: site.origin.y + 1 };
    put(middle, blockShadow(new Footprint(middle, 0.8, 0).corners(), gateHeight));
  }
  const skull = skullSite(map);
  if (skull && builds(s, Math.floor(skull.x), Math.floor(skull.y))) {
    const key = `${skull.x}:${skull.y}`;
    let size = skulls.get(key);
    if (!size) {
      const body = shapesBounds(outcropShapes('skull', skull, skullWidth, false), 0);
      skulls.set(key, (size = { half: body.w * 0.42, tall: body.h * 0.5 }));
    }
    const foot = project(skull.x, skull.y);
    put(skull, moundShadow(foot, size.half, size.half * 0.36, size.tall));
  }
  const volcano = map.volcano();
  if (volcano && (s.mistLifted || map.revealed(volcano.center())) && builds(s, Math.floor(volcano.center().x), Math.floor(volcano.center().y))) {
    const footprint = volcanoFootprint(volcano),
      ground = footprint.corners().map((p) => project(p.x, p.y)),
      half = (Math.max(...ground.map((p) => p.x)) - Math.min(...ground.map((p) => p.x))) / 2,
      heart = project(volcano.center().x, volcano.center().y);
    put(volcano.center(), moundShadow(heart, half * 0.8, half * 0.36, volcanoHeight * 0.5));
  }
  s.wreath?.pieces.forEach((piece) => {
    if (!builds(s, Math.floor(piece.at.x), Math.floor(piece.at.y))) return;
    piece.limbs.forEach((limb, i) => {
      const { edge, ends } = wreathOutlines(piece)[i];
      put(piece.at, limbShadow(edge, ends, limb.water ? 3 : 9));
    });
  });
  const state = s.castShadows;
  for (let row = 0; row < Math.max(state.rows.length, ...[...rows.keys()].map((r) => r + 1)); row++)
    castRow(state, row, 'standing', rows.get(row) ?? []);
  layBranch(s, town);
}
/** The great branch's silhouette on the water, built again only when its leaves change. */
function layBranch(s: WorldRendererState, town: Town): void {
  const map = town.map(),
    foot = worldTreeFoot(map),
    had = branches.get(s);
  if (!foot || !builds(s, Math.floor(foot.x), Math.floor(foot.y)) || s.editorView) {
    if (had) s.shadows.remove(had.holder);
    branches.delete(s);
    return;
  }
  const growth = boughGrowth(town),
    plan = branchPlan(map),
    base = project(foot.x, foot.y),
    key = `${base.x}:${base.y}:${growth.leaf}:${growth.sprays}:${plan.lift}:${plan.raised}:${plan.grand ?? 1}:${plan.narrow ?? 1}:${!!plan.upright}`;
  if (had?.key === key && s.shadows.children.includes(had.holder)) return;
  if (had) s.shadows.remove(had.holder);
  const node = new SceneNode(),
    holder = new SceneNode().add(node).clip(seaAround(map, foot));
  paintBranchSilhouette(node, base, growth, plan, shadowRules.ink);
  s.shadows.add(holder);
  branches.set(s, { key, node, holder, base });
}
/** Tiles round the branch's foot whose sea its shadow may lie on. */
const branchReach = 44;
/** The sea round the branch's foot as one outline in world pixels: its shadow lies on the water and never on land. */
function seaAround(map: WorldMap, foot: Point): ShapeNode {
  const x0 = Math.max(0, Math.floor(foot.x) - branchReach),
    y0 = Math.max(0, Math.floor(foot.y) - branchReach),
    x1 = Math.min(map.width(), Math.floor(foot.x) + branchReach),
    y1 = Math.min(map.height(), Math.floor(foot.y) + branchReach),
    nx = x1 - x0,
    ny = y1 - y0,
    field = new Float32Array((nx + 1) * (ny + 1)),
    wet = (x: number, y: number) => (map.inside(x, y) && isWater(map.at(x, y).terrain) ? 1 : -1);
  // Each corner of the grid is as wet as the four tiles round it.
  for (let y = 0; y <= ny; y++)
    for (let x = 0; x <= nx; x++)
      field[y * (nx + 1) + x] = wet(x0 + x - 1, y0 + y - 1) + wet(x0 + x, y0 + y - 1) + wet(x0 + x - 1, y0 + y) + wet(x0 + x, y0 + y) - 0.5;
  const rings = new Rings();
  fieldRegion(rings, field, nx, ny, x0, y0, 1, 1);
  for (let i = 0; i < rings.used; i += 2) {
    const p = project(rings.points[i], rings.points[i + 1]);
    rings.points[i] = p.x;
    rings.points[i + 1] = p.y;
  }
  return new ShapeNode().fill(255, 255, 255, 255).outline(rings);
}
/** Where the great branch's silhouette rises from, and its holder, for laying it down along the light. */
export const branchShadow = (s: WorldRendererState): { node: SceneNode; holder: SceneNode; base: Point } | undefined => branches.get(s);
/**
 * Each frame: the day's light from the world's clock and sky, the rows in view drawn again when it has moved on, and
 * the branch's silhouette laid along it. Shadows fade out at night and under rain, and are fainter under cloud.
 */
export function lightShadows(s: WorldRendererState, town: Town): number {
  const sky = town.titleSky ?? { year: town.yearFraction(), day: town.dayFraction() },
    clear = (0.2 + 0.8 * s.shownSun) * (1 - 0.25 * s.shownCloudy),
    light = sunlight(sky.day, sky.year, litClimate(town).night, clear, s.view.zoom >= shadowRules.smoothZoom),
    // The editor's far view: a tree is a few pixels there.
    shown = !(s.editorView && s.view.zoom < 0.33),
    was = s.castShadows.light?.key,
    drawn = showShadows(s.castShadows, light, viewRect(s), shown),
    branch = branches.get(s);
  if (branch) {
    if (light.key !== was || branch.node.matrix === identity) branch.node.transform(branchMatrix(branch.base, light) as unknown as Matrix);
    const seen = s.worldTree?.seen !== false ? 255 : 0;
    if (branch.holder.alpha !== seen) branch.holder.opacity(seen);
  }
  return drawn;
}
