// A building's two moments, read from the engine and never fed back: finished (the stroke that completes it, when the
// app plays its completion sample) and razed (struck down to nothing by raiders). Finished, a few big two-tone puffs of
// the ground's dust billow up off the front of its foot in front of it, veiling its lower half for a moment before they
// thin and drift away (the user, 2026-12-01: "The building's dust cloud should be bigger and fewer in number, and should
// cover the building slightly"), a few chips of what it is built of fly off its walls and a thatched or turfed roof
// sheds a little straw; razed, the cloud is a little bigger and more chips fall. Flat particles held on threes, under a
// second, no ring and no glow (`particles/particle-recipes.ts`: `finish-cloud`, `finish-cloud-under`, `finish-chip`,
// `finish-straw`). Nothing with reduced motion: the sound and the music's moment carry it.
import { structureSpec, type Structure } from '../../engine/src/building-catalog';
import { Footprint, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { buildingAssetId } from './building-assets';
import { roofOf } from './building-materials';
import { burstAt } from './particles/particle-emitters';
import { Footing, footingAt } from './footfall-dust';
import { namedTone } from './particles/particle-tones';
import type { Recipe } from './particles/particle-recipe';
import type { WorldRendererState } from './world-renderer-state';

export const buildingMomentRules = {
  /**
   * Its dust: `base` puffs for a building one tile across and one more a tile beyond, over the middle `span` of the
   * front of its foot (so it billows before the building, not round it) and `out` tiles outside it, leaning out by up to `lean` radians, born within `stagger` seconds of each other, sized by
   * its width in tiles but no more than its drawn height over `tall` pixels (never under `least`), lifted unevenly by up
   * to `rise` pixels so their tops never stand in a row (`razed` times larger when it is struck down).
   */
  cloud: { base: 4, out: 0.1, lean: 0.22, stagger: 0.07, least: 0.55, tall: 28, rise: 5, razed: 1.15, span: 0.62 },
  /** Pieces of straw or turf a thatched or turfed roof sheds as it is finished. */
  straw: 2,
  /** Below this health a building that is gone was razed, not cleared. */
  razed: 0.6,
};
interface Known {
  built: boolean;
  health: number;
  kind: Structure;
  center: Point;
  angle: number;
  /** Pixels from its foot to the top of its drawing, while it was drawn. */
  height: number;
  /** The frame it was last seen standing. */
  seen: number;
}
const known = new WeakMap<WorldRendererState, { town: Town; buildings: Map<number, Known>; frame: number }>();

/** Watches every building for its finishing and its razing; call once a frame after the buildings are animated. */
export function buildingMoments(s: WorldRendererState, town: Town): void {
  let mark = known.get(s);
  const fresh = !mark || mark.town !== town;
  // A new town (a load, a new game, the title's scene) starts from what stands: nothing old is celebrated.
  if (!mark || fresh) known.set(s, (mark = { town, buildings: new Map(), frame: 0 }));
  const seen = mark.buildings,
    frame = ++mark.frame;
  let count = 0;
  for (const b of town.buildings()) {
    ++count;
    const built = b.built(),
      was = seen.get(b.id);
    if (was && was.built === built && was.health === b.health) {
      was.seen = frame;
      continue;
    }
    const visual = s.visuals.get(b.id),
      height = visual ? Math.max(10, project(b.center.x, b.center.y).y - (project(b.corner().x, b.corner().y).y - visual.layout.originY) - 12) : (was?.height ?? 16);
    if (was && built && !was.built && !fresh && !s.reducedMotion) finished(s, town, b.id, b.kind, b.center, b.angle, height, town.clock());
    seen.set(b.id, { built, health: b.health, kind: b.kind, center: { ...b.center }, angle: b.angle, height, seen: frame });
  }
  if (seen.size === count) return;
  for (const [id, was] of seen) {
    if (was.seen === frame) continue;
    seen.delete(id);
    if (was.built && was.health < buildingMomentRules.razed && !s.reducedMotion) razed(s, town, id, was);
  }
}
/** What its walls are mostly made of, by its cost: stone or timber. */
function wallOf(kind: Structure): 'wood' | 'stone' {
  const cost = structureSpec(kind).cost;
  return (cost.stone ?? 0) + (cost.cutStone ?? 0) > (cost.wood ?? 0) + (cost.planks ?? 0) ? 'stone' : 'wood';
}
/** The front of its foot as the player sees it: the two edges that meet at its nearest corner. */
function front(kind: Structure, center: Point, angle: number): [Point, Point, Point] {
  const corners = new Footprint(center, structureSpec(kind).size / 2, angle).corners();
  let near = 0;
  for (let i = 1; i < 4; ++i) if (corners[i].x + corners[i].y > corners[near].x + corners[near].y) near = i;
  return [corners[(near + 3) % 4], corners[near], corners[(near + 1) % 4]];
}
/** Which dust a building's foot raises, by the ground it stands on: its two tones. */
function dustOf(s: WorldRendererState, town: Town, center: Point): [string, string] {
  const footing = footingAt(s, town, center),
    tone = footing === Footing.Snow ? 'snow' : footing === Footing.Ash ? 'ash' : footing === Footing.Road ? 'sand' : 'bone';
  return [tone, `${tone}.shade`];
}
/**
 * A few big puffs of dust billowing up off the front of its foot, in front of it, so for a moment they veil its lower
 * half: `cloud.base` for a building one tile across and one more for each further tile, each sized by its width.
 */
function dustCloud(s: WorldRendererState, town: Town, kind: Structure, center: Point, angle: number, height: number, seed: number, at: number, grow = 1): void {
  const size = structureSpec(kind).size,
    [a, b, c] = front(kind, center, angle),
    count = buildingMomentRules.cloud.base + Math.max(0, Math.round(size - 1)),
    first = Math.hypot(b.x - a.x, b.y - a.y),
    whole = first + Math.hypot(c.x - b.x, c.y - b.y),
    middle = project(center.x, center.y),
    half = size * 32,
    [lit, shade] = dustOf(s, town, center),
    // As wide as it is, but no taller than it stands: a campfire's cloud stays low.
    scale = Math.min(Math.max(1, size), Math.max(buildingMomentRules.cloud.least, height / buildingMomentRules.cloud.tall)) * grow;
  for (let k = 0; k < count; ++k) {
    // Spread over the middle of the two front edges, about the corner nearest the viewer.
    const along = (0.5 + ((k + 0.5) / count - 0.5) * buildingMomentRules.cloud.span) * whole,
      [from, to, u] = along <= first ? [a, b, along / first] : [b, c, (along - first) / Math.max(1e-6, whole - first)],
      at2 = { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u },
      out = Math.hypot(at2.x - center.x, at2.y - center.y) || 1,
      foot = { x: at2.x + ((at2.x - center.x) / out) * buildingMomentRules.cloud.out, y: at2.y + ((at2.y - center.y) / out) * buildingMomentRules.cloud.out },
      lean = Math.max(-1, Math.min(1, (project(foot.x, foot.y).x - middle.x) / half)) * buildingMomentRules.cloud.lean,
      when = at + buildingMomentRules.cloud.stagger * hash01(seed, k, 0xc10d),
      burst = { foot, lift: 2 + buildingMomentRules.cloud.rise * scale * hash01(seed, k, 0x11f7), seed: (seed + k * 7919) >>> 0, at: when, scale, angle: -Math.PI / 2 + lean };
    burstAt(s, town, 'finish-cloud-under', { ...burst, dx: 2, dy: 1.5, tones: [namedTone(`${shade}@235`)] });
    burstAt(s, town, 'finish-cloud', { ...burst, tones: [namedTone(`${lit}@235`)] });
  }
}
function chips(s: WorldRendererState, town: Town, kind: Structure, center: Point, height: number, seed: number, at: number, change?: Partial<Recipe>): void {
  const wall = wallOf(kind),
    roof = roofOf(buildingAssetId(kind)),
    ground = project(center.x, center.y).y + 2;
  burstAt(s, town, 'finish-chip', {
    foot: center, lift: height * 0.55, seed, at, ground,
    tones: [namedTone(wall), namedTone(`${wall}.shade`)], toneB: namedTone(`${wall}.shade`),
    change: { ...(wall === 'stone' ? { shape: 'facet' as const, size: [0.95, 1.35] as const } : {}), ...change },
  });
  // Shingle and slate roofs throw a few of their own pieces too.
  if (roof === 'shingle' || roof === 'roofSlate')
    burstAt(s, town, 'finish-chip', {
      foot: center, lift: height * 0.85, seed: seed + 3, at: at + 0.02, ground,
      tones: [namedTone(roof)], toneB: namedTone(`${roof}.shade`),
      change: { count: 2, lean: 1, shape: 'facet', size: [0.85, 1.15], ...change },
    });
}
function finished(s: WorldRendererState, town: Town, id: number, kind: Structure, center: Point, angle: number, height: number, at: number): void {
  const seed = (id * 7919 + 0x51ed) >>> 0,
    roof = roofOf(buildingAssetId(kind)),
    base = project(center.x, center.y),
    half = structureSpec(kind).size / 2;
  dustCloud(s, town, kind, center, angle, height, seed + 5, at);
  chips(s, town, kind, center, height, seed, at);
  if (roof !== 'thatch' && roof !== 'turf') return;
  // A thatched or turfed roof sheds a little of itself, curling down off its eaves.
  for (let i = 0; i < buildingMomentRules.straw; ++i) {
    const side = i % 2 ? 1 : -1,
      vary = (salt: number) => hash01(seed, i, salt);
    burstAt(s, town, 'finish-straw', {
      foot: center, dx: side * (6 + 10 * half * vary(1)), lift: height * (0.6 + 0.25 * vary(2)), seed: seed + 11 + i,
      at: at + 0.05 + 0.06 * i, ground: base.y + 2 + 6 * half * vary(3), angle: 0,
      tones: [namedTone(roof)], toneB: namedTone(`${roof}.shade`),
      change: { speed: side * (6 + 10 * vary(4)) },
    });
  }
}
/** Struck down to nothing: its timbers or stones fall round its foot and a wider kick runs along it. */
function razed(s: WorldRendererState, town: Town, id: number, was: Known): void {
  const seed = (id * 7919 + 0x7a2e) >>> 0,
    at = town.clock();
  dustCloud(s, town, was.kind, was.center, was.angle, was.height, seed + 5, at, buildingMomentRules.cloud.razed);
  chips(s, town, was.kind, was.center, was.height * 0.5, seed, at, { count: 5, lean: 3, speed: [35, 70] });
}
