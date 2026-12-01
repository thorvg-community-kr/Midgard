// The World Tree's wreath: Midgard lies in the tree's crown, so its branches lie along the sea round the whole
// continent, as the old picture of the world held in the branches has it. Each piece is a branch about three tiles
// off the land, a dozen tiles from the next: a limb lying on the water with its end dipping into a bay, or one
// arching low over a cove, with sprays. Each belongs to the place of Ymir's thought nearest to it: its sprays are bare
// until the first tree child is made, then green, and gold once that place is purified. Derived from the map, the
// seed and the saved facts; nothing is saved. A piece is built the first time it comes into view and shown only
// while it is. Limbs, and the small wood that carries the sprays' leaves, are drawn by branch-shape.ts; the leaves are
// Codex's crown branch kit (round 4, sheet G), traced by studies/world-tree/bake-wreath.py. A bare piece is its limb
// alone: no bare twig is drawn.
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import { point, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { findRealmArea, inArea, type RealmArea } from '../../engine/src/realm-layout';
import { DungeonKind, Terrain } from '../../engine/src/world-types';
import { sealable } from '../../engine/src/gate-seals';
import { inPlay } from '../../engine/src/play-area';
import { boughGrowth, worldTreeFoot } from '../../engine/src/world-tree-bough';
import type { WorldMap } from '../../engine/src/world-map';
import type { TownState } from '../../engine/src/town-state';
import { Rect } from '../../native-ui/src/types';
import { SceneNode, ShapeNode } from './paint';
import { seaDistance } from './sea-distance';
import { inLimb, limbBox, paintLimb, paintTwigs, sampleSpine, type SpineSample } from './branch-shape';
import { sprayDensity, sprayDrop, sprayPaths, spraySize, stalksOf, type BakedPath } from './world-tree-bough';
import kit from './assets/world-wreath.json';

export const wreathRules = {
  /** Tiles of sea between the land and where a piece lies: three, or up to two more where the coast is crowded. */
  off: 3,
  /** Least tiles between two pieces. */
  spacing: 11,
  /** Tiles kept clear of the map's edge, round a giant hall, round a raised gate's square and round the great branch. */
  edge: 3,
  hall: 5,
  gate: 5,
  tree: 16,
  /** A limb's length on the screen and its thickness at its thick end, in world pixels. */
  length: [260, 380],
  thick: 34,
  /** How high an arching limb rises over the water at its middle. */
  arch: 70,
  /** The kit's sprays' size. */
  leaves: 0.4,
  /** World pixels round a limb within which a land tile's middle counts as covered. */
  clear: 18,
};
export type WreathKind = 'lie' | 'arch';
export interface WreathLimb {
  chain: Point[];
  /** Thickness at the thick end, and how far it tapers. */
  thick: number;
  water: boolean;
}
export interface WreathPiece {
  /** The tile it lies on, and its row of the world's depth order. */
  at: Point;
  row: number;
  kind: WreathKind;
  /** The place of the thought it belongs to (an index of `map.dungeons()`), or -1. */
  gate: number;
  /** The limb. */
  limbs: WreathLimb[];
  /** Where each spray's stalk leaves the limb, which way it reaches and how it is turned. */
  leaves: { at: Point; mirror: boolean; turn: number; place: number }[];
  /** What it covers on the screen, in world pixels. */
  bounds: Rect;
}
export type WreathLeaf = 'bare' | 'green' | 'gold';
// The thick end narrows where it goes into the water, so no cut end shows above the ripple.
const widthOf = (limb: WreathLimb) => (u: number) => limb.thick * Math.min(1, 0.3 + u * 7) * (1 - 0.62 * u) * (1 + 0.08 * Math.sin(u * 11));
const samplesOf = (limb: WreathLimb): SpineSample[] => sampleSpine(limb.chain, 10);

/** Each limb of a piece as an outline round its spine (one side, then the other back), and the limb's two ends. */
export function wreathOutlines(piece: WreathPiece): { edge: Point[]; ends: [Point, Point] }[] {
  return piece.limbs.map((limb) => {
    const samples = samplesOf(limb),
      width = widthOf(limb),
      side = (k: number) => samples.map((s) => ({ x: s.at.x - s.dir.y * k * width(s.u) * 0.5, y: s.at.y + s.dir.x * k * width(s.u) * 0.5 }));
    return { edge: [...side(1), ...side(-1).reverse()], ends: [samples[0].at, samples[samples.length - 1].at] };
  });
}

/** The nearest place of the thought to a tile, by its index in the map's sites, or -1. */
function ownerOf(map: WorldMap, at: Point): number {
  let best = -1,
    far = Infinity;
  map.dungeons().forEach((site, i) => {
    if (!sealable(site)) return;
    const d = Math.hypot(site.origin.x + 1 - at.x, site.origin.y + 1 - at.y);
    if (d < far) {
      far = d;
      best = i;
    }
  });
  return best;
}
const layouts = new WeakMap<WorldMap, { key: string; pieces: WreathPiece[] }>();
/** The wreath of this map: the same pieces for the same map, seed and raised gate. */
export function wreathPieces(map: WorldMap, realm: RealmArea | null = findRealmArea(map)): WreathPiece[] {
  const key = `${map.seed()}:${realm ? `${realm.x},${realm.y},${realm.size}` : '-'}:${sprayDensity.level}`,
    cached = layouts.get(map);
  if (cached?.key === key) return cached.pieces;
  const pieces = layWreath(map, realm);
  layouts.set(map, { key, pieces });
  return pieces;
}
function layWreath(map: WorldMap, realm: RealmArea | null): WreathPiece[] {
  const w = map.width(),
    h = map.height(),
    seed = map.seed(),
    rules = wreathRules,
    sea = seaDistance(map, realm),
    distAt = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 1e6 : sea[Math.floor(y) * w + Math.floor(x)]),
    land = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && map.at(Math.floor(x), Math.floor(y)).terrain !== Terrain.Sea,
    halls = map.dungeons().filter((site) => site.kind === DungeonKind.GiantHall),
    gate = realm ? { x: realm.x - rules.gate, y: realm.y - rules.gate, size: realm.size + rules.gate * 2 } : null,
    tree = worldTreeFoot(map),
    candidates: Point[] = [];
  for (let y = rules.edge; y < h - rules.edge; ++y)
    for (let x = rules.edge; x < w - rules.edge; ++x) {
      const d = sea[y * w + x];
      if (d < rules.off - 0.5 || d > rules.off + 1.5 || map.at(x, y).terrain !== Terrain.Sea) continue;
      const p = point(x + 0.5, y + 0.5);
      if (inArea(gate, p) || (tree && Math.hypot(p.x - tree.x, p.y - tree.y) < rules.tree)) continue;
      if (halls.some((site) => Math.hypot(site.origin.x + 1 - p.x, site.origin.y + 1 - p.y) < rules.hall)) continue;
      candidates.push(p);
    }
  const order = candidates.map((p) => ({ p, k: hash01(seed, p.x * 7, p.y * 13, 0x77ee) })).sort((a, b) => a.k - b.k);
  const taken: Point[] = [],
    pieces: WreathPiece[] = [];
  for (const { p } of order) {
    if (taken.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < rules.spacing)) continue;
    const piece = pieceAt(p, seed, distAt, land);
    if (!piece) continue;
    taken.push(p);
    piece.gate = ownerOf(map, p);
    pieces.push(piece);
  }
  // Every place has its own stretch of the wreath: the piece nearest it is its own, even where another is nearer.
  map.dungeons().forEach((site, gate) => {
    if (!sealable(site) || pieces.some((piece) => piece.gate === gate)) return;
    const at = point(site.origin.x + 1, site.origin.y + 1),
      counts = new Map<number, number>();
    for (const piece of pieces) counts.set(piece.gate, (counts.get(piece.gate) ?? 0) + 1);
    const spare = pieces
      .filter((piece) => (counts.get(piece.gate) ?? 0) > 1)
      .sort((a, b) => Math.hypot(a.at.x - at.x, a.at.y - at.y) - Math.hypot(b.at.x - at.x, b.at.y - at.y))[0];
    if (spare) spare.gate = gate;
  });
  return pieces.sort((a, b) => a.row - b.row || a.at.x - b.at.x);
}
/**
 * One branch laid on the tile `p` along the coast: its thick end comes up out of the water, it bends once or twice
 * and its thin end lies on the water or reaches over a cove, with two or three twigs. Tried in both directions, as
 * an arch and lying, longer and shorter, until it covers no land; null if none fits.
 */
function pieceAt(
  p: Point,
  seed: number,
  distAt: (x: number, y: number) => number,
  land: (x: number, y: number) => boolean,
): WreathPiece | null {
  const rules = wreathRules,
    nx = distAt(p.x + 1, p.y) - distAt(p.x - 1, p.y),
    ny = distAt(p.x, p.y + 1) - distAt(p.x, p.y - 1),
    tx = -ny,
    ty = nx;
  let sx = (tx - ty) * 32,
    sy = (tx + ty) * 16;
  if (sx < 0) {
    sx = -sx;
    sy = -sy;
  }
  const lean = Math.max(-0.35, Math.min(0.35, Math.atan2(sy, sx || 1))),
    foot = project(p.x, p.y),
    r = (k: number) => hash01(seed, p.x * 3 + k, p.y * 5, 0x3a6),
    first = r(0) < 0.5 ? 1 : -1,
    archFirst = r(1) < 0.4;
  for (const [kind, mirror, scale] of [
    [archFirst ? 'arch' : 'lie', first, 1],
    [archFirst ? 'arch' : 'lie', -first, 1],
    [archFirst ? 'lie' : 'arch', first, 1],
    ['lie', first, 0.7],
    ['lie', -first, 0.7],
  ] as const) {
    const length = (rules.length[0] + (rules.length[1] - rules.length[0]) * r(2)) * scale,
      along = point(Math.cos(lean) * mirror, Math.sin(lean)),
      across = point(-along.y * mirror, along.x * mirror),
      at = (t: number, off: number) => point(foot.x + along.x * length * (t - 0.5) + across.x * off, foot.y + along.y * length * (t - 0.5) + across.y * off - (kind === 'arch' ? 0 : 6)),
      bend = 26 + 30 * r(3),
      lift = (t: number) => (kind === 'arch' ? -rules.arch * scale * Math.sin(Math.PI * t) : 0),
      spine = [0, 0.18, 0.36, 0.5, 0.66, 0.84, 1].map((t, i) => {
        const q = at(t, (i % 3 === 1 ? bend : i % 3 === 2 ? -bend * 0.6 : 0) * (kind === 'arch' ? 0.4 : 1));
        return point(q.x, q.y + lift(t));
      }),
      main: WreathLimb = { chain: spine, thick: rules.thick * (0.85 + 0.3 * r(4)), water: true },
      mainSamples = samplesOf(main),
      leaves: WreathPiece['leaves'] = [];
    // One to three of the kit's sprays leave the limb, turned up or hanging, each on its own stalk from within it: as
    // sparse as the great branch's (`sprayDensity`).
    const level = sprayDensity.level,
      count = level >= 0.7 ? 2 + (r(5) < 0.35 ? 1 : 0) : level >= 0.5 ? 1 + (r(5) < 0.5 ? 1 : 0) : 1;
    for (let i = 0; i < count; ++i) {
      const u = count === 1 ? 0.5 + 0.15 * r(6) : 0.3 + (0.55 * i) / Math.max(1, count - 1),
        s = mainSamples.reduce((best, x) => (Math.abs(x.u - u) < Math.abs(best.u - u) ? x : best)),
        up = i % 2 === 0,
        across = (main.thick * (1 - 0.62 * u)) / 2,
        side = up ? -1 : 1;
      leaves.push({
        at: point(s.at.x - s.dir.y * across * side * mirror * 0.3, s.at.y + Math.abs(s.dir.x) * across * side * 0.3),
        mirror: along.x < 0,
        turn: (up ? -0.55 : 0.45) * (along.x < 0 ? -1 : 1) + Math.atan2(s.dir.y, Math.abs(s.dir.x)) * 0.5,
        place: Math.floor(p.x * 3 + p.y * 5) + i,
      });
    }
    const limbs = [main];
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      clear = true;
    for (const limb of limbs) {
      const samples = samplesOf(limb),
        box = limbBox(samples, widthOf(limb));
      x0 = Math.min(x0, box.x0);
      y0 = Math.min(y0, box.y0);
      x1 = Math.max(x1, box.x1);
      y1 = Math.max(y1, box.y1);
      if (coversLand(samples, widthOf(limb), land)) clear = false;
    }
    // A spray reaches out from its stalk: its box must keep off the land too.
    const reachOut = 390 * rules.leaves * 1.16,
      leafBox = (q: Point, mirror: boolean) => new Rect(mirror ? q.x - reachOut : q.x, q.y - 100 * rules.leaves * 1.6, reachOut, 180 * rules.leaves * 1.6);
    for (const leaf of leaves) {
      const b = leafBox(leaf.at, leaf.mirror);
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
      if (boxCoversLand(b, land)) clear = false;
    }
    if (clear)
      return { at: p, row: Math.floor(p.x) + Math.floor(p.y), kind, gate: -1, limbs, leaves, bounds: new Rect(x0, y0, x1 - x0, y1 - y0 + 24) };
  }
  return null;
}
/** The tiles round a screen point. */
function tilesNear(x0: number, y0: number, x1: number, y1: number): Point[] {
  const tile = (x: number, y: number) => point((x / 32 + y / 16) / 2, (y / 16 - x / 32) / 2),
    corners = [tile(x0, y0), tile(x1, y0), tile(x0, y1), tile(x1, y1)],
    out: Point[] = [];
  for (let y = Math.floor(Math.min(...corners.map((c) => c.y))) - 1; y <= Math.max(...corners.map((c) => c.y)) + 1; ++y)
    for (let x = Math.floor(Math.min(...corners.map((c) => c.x))) - 1; x <= Math.max(...corners.map((c) => c.x)) + 1; ++x) out.push(point(x, y));
  return out;
}
/** Whether a limb lies over any land tile's middle: what stands there would be covered. */
function coversLand(samples: readonly SpineSample[], width: (u: number) => number, land: (x: number, y: number) => boolean): boolean {
  const box = limbBox(samples, width);
  return tilesNear(box.x0, box.y0, box.x1, box.y1).some(
    (t) => land(t.x, t.y) && inLimb(samples, width, project(t.x + 0.5, t.y + 0.5), wreathRules.clear),
  );
}
function boxCoversLand(box: Rect, land: (x: number, y: number) => boolean): boolean {
  return tilesNear(box.x, box.y, box.x + box.w, box.y + box.h).some((t) => {
    if (!land(t.x, t.y)) return false;
    const m = project(t.x + 0.5, t.y + 0.5);
    return box.contains(m.x, m.y);
  });
}

/**
 * What a piece's sprays wear: gold where it lies in the play area, the living shore that is defended, and green
 * round the rest of the continent. They count nothing and never change (`boughGrowth`).
 */
export function wreathLeaf(town: TownState, piece: WreathPiece): WreathLeaf {
  return inPlay(town.world, piece.at) ? 'gold' : 'green';
}

/**
 * Paints a piece: the limb's water line, then once its sprays are out their stalks, which come out from behind the
 * limb, then the limb (two tones, fissures), then the leaves.
 */
export function paintWreathPiece(into: SceneNode, piece: WreathPiece, leaf: WreathLeaf): void {
  const k = wreathRules.leaves,
    part = leaf === 'gold' ? 'spray-gold' : 'spray-green',
    stalks =
      leaf === 'bare'
        ? []
        : paintTwigs(
            piece.leaves.flatMap((at) => {
              const size = k * spraySize(at.place);
              return stalksOf(part, at.at, { wide: at.mirror ? -size : size, high: size, turn: at.turn }, sprayDrop(at.place));
            }),
            'bark',
          );
  piece.limbs.forEach((limb, i) => {
    const shapes = paintLimb(samplesOf(limb), widthOf(limb), {
      material: 'bark',
      fissures: i ? 0 : 5,
      seed: Math.floor(piece.at.x * 31 + piece.at.y * 7 + i),
      water: limb.water ? (piece.kind === 'arch' ? { on: [], dips: [0, 1] } : { on: [[0.08, 1]], dips: [0] }) : undefined,
    }),
      // The water line (shadow and foam) lies on the sea under everything of the piece.
      water = limb.water ? 2 : 0;
    shapes.slice(0, water).forEach((shape) => into.add(shape));
    if (i === 0) stalks.forEach((shape) => into.add(shape));
    shapes.slice(water).forEach((shape) => into.add(shape));
  });
  if (leaf === 'bare') return;
  // The kit's leaves in the state its place has reached, one fill a tone.
  const fills = new Map<string, ShapeNode>();
  const paths: readonly BakedPath[] = kit[part].leaves;
  paths.forEach((path, index) => {
    const key = `${path.ink}.${path.tone}`;
    if (!fills.has(key)) {
      const c = palette[path.ink as MaterialName][path.tone as 'lit' | 'shade'];
      fills.set(key, new ShapeNode().fill(c[0], c[1], c[2], 255));
    }
    for (const at of piece.leaves) {
      // Each spray without the leaf of its dropped side stalk, at its own size.
      if (!sprayPaths(part, paths.map((_, i) => i), sprayDrop(at.place)).includes(index)) continue;
      const size = k * spraySize(at.place);
      trace(fills.get(key)!, [path], at.at, at.mirror ? -size : size, size, at.turn);
    }
  });
  for (const fill of fills.values()) into.add(fill);
}
/** Appends baked loops set about `at`, scaled and turned. */
function trace(shape: ShapeNode, paths: readonly BakedPath[], at: Point, wide: number, high: number, turn: number): void {
  const c = Math.cos(turn),
    s = Math.sin(turn),
    px = (u: number, v: number) => at.x + u * wide * c - v * high * s,
    py = (u: number, v: number) => at.y + u * wide * s + v * high * c;
  for (const path of paths)
    for (const loop of path.loops) {
      shape.moveTo(px(loop[0], loop[1]), py(loop[0], loop[1]));
      for (let i = 2; i < loop.length; i += 6)
        shape.cubicTo(
          px(loop[i], loop[i + 1]), py(loop[i], loop[i + 1]),
          px(loop[i + 2], loop[i + 3]), py(loop[i + 2], loop[i + 3]),
          px(loop[i + 4], loop[i + 5]), py(loop[i + 4], loop[i + 5]),
        );
      shape.close();
    }
}

/** What the renderer keeps of the wreath: one holder a piece, filled the first time it is seen. */
export interface WreathArt {
  key: string;
  pieces: WreathPiece[];
  holders: SceneNode[];
  /** What each piece was built wearing, or null while it is not built. */
  worn: (WreathLeaf | null)[];
  /** The view and the growth last culled for. */
  seen: string;
}
export function wreathArt(map: WorldMap, realm: RealmArea | null, previous: WreathArt | null): WreathArt {
  const pieces = wreathPieces(map, realm),
    key = `${map.seed()}:${pieces.length}:${realm ? realm.x : -1}`;
  if (previous && previous.key === key && previous.pieces === pieces) return previous;
  return { key, pieces, holders: pieces.map(() => new SceneNode().opacity(0)), worn: pieces.map(() => null), seen: '' };
}
/**
 * Shows the pieces whose box meets the view and hides the rest; a piece is built the first time it is seen and
 * built again only when what its twigs wear changes. Runs only when the view or the saved facts it reads change.
 */
export function cullWreath(art: WreathArt, town: TownState, view: Rect, sealed: number): void {
  const grown = boughGrowth(town).leaf,
    seen = `${Math.round(view.x)},${Math.round(view.y)},${Math.round(view.w)},${Math.round(view.h)},${sealed},${grown}`;
  if (seen === art.seen) return;
  art.seen = seen;
  art.pieces.forEach((piece, i) => {
    const b = piece.bounds,
      inView = b.x < view.x + view.w && b.x + b.w > view.x && b.y < view.y + view.h && b.y + b.h > view.y,
      holder = art.holders[i];
    if (inView) {
      const leaf = wreathLeaf(town, piece);
      if (art.worn[i] !== leaf) {
        holder.remove();
        paintWreathPiece(holder, piece, leaf);
        art.worn[i] = leaf;
      }
    }
    const alpha = inView ? 255 : 0;
    if (holder.alpha !== alpha) holder.opacity(alpha);
  });
}
