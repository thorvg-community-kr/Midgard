// A building's two moments, read from the engine and never fed back: finished (the stroke that completes it, when the
// app plays its completion sample) and razed (struck down to nothing by raiders). Finished, it throws a few chips of
// what it is built of up off its walls and roof, a low kick of dust runs along its foot and a thatched or turfed roof
// sheds a little straw; razed, more chips fall and the kick is wider. Flat two-tone particles only, about half a second,
// no ring and no cloud over the building (`particles/particle-recipes.ts`: `finish-chip`, `finish-kick`,
// `finish-straw`). Nothing with reduced motion: the sound and the music's moment carry it.
import { structureSpec, type Structure } from '../../engine/src/building-catalog';
import { Footprint, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { buildingAssetId } from './building-assets';
import { roofOf } from './building-materials';
import { burstAlong, burstAt } from './particles/particle-emitters';
import { namedTone } from './particles/particle-tones';
import type { Recipe } from './particles/particle-recipe';
import type { WorldRendererState } from './world-renderer-state';

export const buildingMomentRules = {
  /** Tiles between kicks of dust along the front of its foot. */
  spacing: 0.4,
  /** Pieces of straw or turf a thatched or turfed roof sheds as it is finished. */
  straw: 3,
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
/** A low kick along the front of its foot, each thrown outward from its middle. */
function footKick(s: WorldRendererState, town: Town, kind: Structure, center: Point, angle: number, seed: number, at: number, scale: number, tone: string): void {
  const [a, b, c] = front(kind, center, angle),
    middle = project(center.x, center.y),
    out = (p: Point) => {
      const q = project(p.x, p.y);
      return Math.atan2(q.y - middle.y, q.x - middle.x);
    },
    tones = [namedTone(`${tone}.shade@175`)],
    toneB = namedTone(`${tone}@205`);
  burstAlong(s, town, 'finish-kick', a, b, buildingMomentRules.spacing, { seed, at, scale, tones, toneB, angle: out({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) });
  burstAlong(s, town, 'finish-kick', b, c, buildingMomentRules.spacing, { seed: seed + 1, at: at + 0.03, scale, tones, toneB, angle: out({ x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 }) });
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
      change: { count: 3, lean: 1, shape: 'facet', size: [0.85, 1.15], ...change },
    });
}
function finished(s: WorldRendererState, town: Town, id: number, kind: Structure, center: Point, angle: number, height: number, at: number): void {
  const seed = (id * 7919 + 0x51ed) >>> 0,
    roof = roofOf(buildingAssetId(kind)),
    base = project(center.x, center.y),
    half = structureSpec(kind).size / 2;
  chips(s, town, kind, center, height, seed, at);
  footKick(s, town, kind, center, angle, seed + 5, at + 0.04, 1, 'bone');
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
  chips(s, town, was.kind, was.center, was.height * 0.7, seed, at, { count: 9, lean: 4, speed: [35, 70] });
  footKick(s, town, was.kind, was.center, was.angle, seed + 5, at + 0.05, 1.25, 'sand');
}
