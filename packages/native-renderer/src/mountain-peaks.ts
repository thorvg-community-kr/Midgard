import { palette, mixTone } from '../../content/src/midgard-palette';
import { isAsh } from './ash-lies';
import { lerp, project, unproject, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { Layer, Terrain } from '../../engine/src/world-types';
import type { WorldMap } from '../../engine/src/world-map';
import { ShapeNode } from './paint';
import { fill, opaque, verticalShade } from './vector-paint';
// Rock darkens toward its foot, as the forest does, so a peak sits in its ground and a peak in front reads apart.
const rockLit = mixTone(palette.stone.lit, palette.stone.shade, 0.35),
  rockShade = mixTone(palette.stone.shade, palette.void.lit, 0.4);
import type { Climate } from './render-types';
const f = Math.fround;
export interface Peak {
  foot: Point;
  rise: number;
  volcanic: boolean;
  lean: number;
  /** Screen pixels from foot to apex. */
  height: number;
  /** Half the base on screen, in pixels. */
  half: number;
  /** How far the base reaches forward of the foot, in pixels. */
  drop: number;
  /** Tiles to the nearest ground that is not mountain: 1 on the edge of a range. */
  depth: number;
  /** One of a range's dominant summits: shoulders on its flanks and always a snow cap. */
  summit: boolean;
}
/** What the painter needs; the layout fields fall back to a lone high peak. */
export type PeakShape = Pick<Peak, 'foot' | 'rise' | 'volcanic' | 'lean'> &
  Partial<Pick<Peak, 'height' | 'half' | 'drop' | 'summit'>>;
/** The old proportions: the walls of a world beyond a gate keep them, so a party in a lane stays in view. */
export const lowPeak = (rise: number): number => f(30 + f(80 * rise));
const lowHalf = (rise: number): number => f(20 + f(20 * rise));
/** A grown fir: a peak no taller than this may be a little steeper than one that stands over the forest. */
export const grownFir = 78;
/** Highest a peak may stand on a base this wide: no needles. */
export const slopeLimit = (base: number): number => Math.max(base, Math.min(f(1.3 * base), grownFir));
/** How far a base may reach past the mountain tiles under it: a quarter of a tile. */
export const baseSlack = 16;
/** Height wanted at a depth into the range: foothills on the edge, summits deep in a broad massif. */
export function depthHeight(depth: number, roll: number): number {
  if (depth <= 1) return f(100 + 25 * roll);
  if (depth === 2) return f(145 + 25 * roll);
  if (depth === 3) return f(185 + 30 * roll);
  return f(220 + 40 * roll);
}
const lowGround = new WeakMap<object, { x: number; y: number; size: number }>();
interface Layout {
  print: number;
  area: string;
  peaks: Map<number, Peak>;
}
const layouts = new WeakMap<WorldMap, Layout>();
const areaKey = (map: WorldMap) => {
  const a = lowGround.get(map);
  return a ? `${a.x}:${a.y}:${a.size}` : '';
};
/** A cheap print of where the mountains are, so a stamped or edited map lays its ranges out again. */
function terrainPrint(map: WorldMap): number {
  let h = 0x811c9dc5;
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < map.width(); x++)
      if (map.at(x, y).terrain === Terrain.Mountain) h = Math.imul(h ^ (y * map.width() + x), 0x01000193);
  return h >>> 0;
}
/** The square of the world beyond a gate, if a party is there: its walls stay low. */
export function settlePeaks(map: WorldMap, area: { x: number; y: number; size: number } | null): void {
  if (area) lowGround.set(map, area);
  else lowGround.delete(map);
  const layout = layouts.get(map);
  if (layout && (layout.area !== areaKey(map) || layout.print !== terrainPrint(map))) layouts.delete(map);
}
/** No taller than the drop from its foot to anything it stands in front of, so it never hides a gate or the World Tree's foot. */
function ceiling(map: WorldMap, foot: Point, half: number): number {
  const at = project(foot.x, foot.y),
    giant = map.giant(),
    marks = map.dungeons().map((d) => ({ x: f(d.origin.x + 1), y: f(d.origin.y + 1) }));
  if (giant) marks.push(giant.center());
  let most = Infinity;
  for (const mark of marks) {
    const p = project(mark.x, mark.y);
    if (p.y < at.y && Math.abs(f(p.x - at.x)) < f(half + 64)) most = Math.min(most, f(at.y - p.y));
  }
  return most;
}
export const volcanicPeak = (map: WorldMap, foot: Point): boolean => map.value(Layer.Heat, foot) > f(0.62);
/** Mountain ground a peak may stand on: not under the World Tree or the volcano, whose own art rises there. */
function rock(map: WorldMap, x: number, y: number): boolean {
  if (!map.inside(x, y) || map.at(x, y).terrain !== Terrain.Mountain) return false;
  const middle = { x: f(x + f(0.5)), y: f(y + f(0.5)) };
  return !map.giant()?.covers(middle) && !map.volcano()?.covers(middle);
}
/** Tiles from every mountain tile to the nearest other ground (8 neighbours, the map's edge counts as other). */
export function mountainDepth(map: WorldMap): Uint8Array {
  const w = map.width(),
    h = map.height(),
    depth = new Uint8Array(w * h),
    queue = new Int32Array(w * h);
  let head = 0,
    tail = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (rock(map, x, y)) {
        let edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
        for (let dy = -1; dy <= 1 && !edge; dy++)
          for (let dx = -1; dx <= 1 && !edge; dx++) if (!rock(map, x + dx, y + dy)) edge = true;
        if (!edge) continue;
        depth[y * w + x] = 1;
        queue[tail++] = y * w + x;
      }
  while (head < tail) {
    const at = queue[head++],
      x = at % w,
      y = (at - x) / w;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx,
          ny = y + dy,
          next = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || depth[next] || !rock(map, nx, ny)) continue;
        depth[next] = Math.min(255, depth[at] + 1);
        queue[tail++] = next;
      }
  }
  return depth;
}
/** Screen pixels of mountain to the left and to the right of a point, along its screen row. */
function run(map: WorldMap, at: Point, reach: number): { left: number; right: number } {
  const solid = (sx: number) => {
    const t = unproject(sx, at.y);
    return rock(map, Math.floor(t.x), Math.floor(t.y));
  };
  let left = 0,
    right = 0;
  while (left < reach && solid(at.x - left - 4)) left += 4;
  while (right < reach && solid(at.x + right + 4)) right += 4;
  return { left, right };
}
/** The walls of a world beyond a gate: one low peak on about half its mountain tiles, as before. */
function wallPeak(map: WorldMap, x: number, y: number): Peak | undefined {
  if (hash01(map.seed(), x, y, 62) >= f(0.55)) return;
  const foot = {
      x: f(f(x + f(0.3)) + f(hash01(map.seed(), x, y, 63) * f(0.4))),
      y: f(f(y + f(0.3)) + f(hash01(map.seed(), x, y, 64) * f(0.4))),
    },
    rise = Math.max(0, Math.min(1, f(map.value(Layer.Ridge, foot) * 7))),
    half = lowHalf(rise);
  return {
    foot,
    rise,
    volcanic: volcanicPeak(map, foot),
    lean: f(f(hash01(map.seed(), x, y, 65) - f(0.5)) * f(0.4)),
    height: lowPeak(rise),
    half,
    drop: f(half * f(0.26)),
    depth: 1,
    summit: false,
  };
}
const inTriangle = (p: Point, a: Point, b: Point, c: Point): boolean => {
  const s = (u: Point, v: Point) => (v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x),
    d1 = s(a, b),
    d2 = s(b, c),
    d3 = s(c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
const outline = (p: Peak) => {
  const b = project(p.foot.x, p.foot.y);
  return {
    left: { x: f(b.x - p.half), y: b.y },
    right: { x: f(b.x + p.half), y: b.y },
    apex: { x: f(b.x + f(f(p.lean * p.half) * f(0.6))), y: f(b.y - p.height) },
  };
};
/** Every peak of the map, laid out once: summits on a coarse lattice deep in each range, foothills on its edge. */
function layOut(map: WorldMap): Map<number, Peak> {
  const w = map.width(),
    seed = map.seed(),
    depth = mountainDepth(map),
    low = lowGround.get(map),
    walled = (x: number, y: number) =>
      !!low && x >= low.x && y >= low.y && x < low.x + low.size && y < low.y + low.size,
    peaks = new Map<number, Peak>();
  // One summit candidate per 4 x 4 cell: its deepest tile.
  const cell = 4,
    ox = Math.floor(hash01(seed, 0, 0, 66) * cell),
    oy = Math.floor(hash01(seed, 0, 0, 67) * cell),
    best = new Map<number, { x: number; y: number; score: number }>();
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < w; x++) {
      const d = depth[y * w + x];
      if (d < 2 || walled(x, y)) continue;
      const key = Math.floor((y + oy) / cell) * 1024 + Math.floor((x + ox) / cell),
        score = d + f(0.8) * hash01(seed, x, y, 68),
        old = best.get(key);
      if (!old || score > old.score) best.set(key, { x, y, score });
    }
  const summits: { x: number; y: number }[] = [];
  for (const c of [...best.values()].sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x))
    if (summits.every((s) => Math.max(Math.abs(s.x - c.x), Math.abs(s.y - c.y)) >= 3)) summits.push(c);
  const isSummit = new Set(summits.map((s) => s.y * w + s.x));
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < w; x++) {
      const d = depth[y * w + x];
      if (!d) continue;
      if (walled(x, y)) {
        const wall = wallPeak(map, x, y);
        if (wall) peaks.set(y * w + x, wall);
        continue;
      }
      const summit = isSummit.has(y * w + x);
      if (!summit && hash01(seed, x, y, 62) >= (d === 1 ? f(0.5) : f(0.3))) continue;
      // Feet scatter along the screen row and barely across it, where a tile is widest.
      const along = f(f(hash01(seed, x, y, 63) - f(0.5)) * (summit ? f(0.3) : f(0.5))),
        across = f(f(hash01(seed, x, y, 64) - f(0.5)) * f(0.12)),
        foot = { x: f(f(x + f(0.5)) + f(along + across)), y: f(f(y + f(0.5)) + f(across - along)) },
        // Between the summits the range stands a tier lower, so they rise out of it.
        wanted = depthHeight(summit ? d : Math.max(1, d - 1), hash01(seed, x, y, 69)),
        at = project(foot.x, foot.y),
        room = run(map, at, f(wanted * f(0.62))),
        // The widest base that stays on the mountain, the foot slid along its row to the middle if need be.
        span = f(f(room.left + room.right) / 2 + baseSlack),
        half = Math.min(f(wanted * (summit ? f(0.62) : f(0.55))), span),
        middle = f(f(at.x - room.left - baseSlack) + half),
        slid = Math.min(Math.max(at.x, middle), f(f(at.x + room.right + baseSlack) - half)),
        moved = unproject(slid, at.y),
        height = Math.min(wanted, slopeLimit(f(2 * half)), ceiling(map, moved, half));
      peaks.set(y * w + x, {
        foot: moved,
        rise: Math.max(0, Math.min(1, f(map.value(Layer.Ridge, moved) * 7))),
        volcanic: volcanicPeak(map, moved),
        lean: f(f(hash01(seed, x, y, 65) - f(0.5)) * f(0.8)),
        height,
        half,
        drop: Math.min(f(half * f(0.26)), f(6 + f((d - 1) * 28))),
        depth: d,
        summit,
      });
    }
  const big = [...peaks]
    .filter(([, p]) => p.summit)
    .map(([key, p]) => ({ p, o: outline(p), x: key % w, y: Math.floor(key / w) }));
  for (const [key, p] of peaks) {
    const x = key % w,
      y = Math.floor(key / w);
    if (p.summit || walled(x, y)) continue;
    for (const s of big) {
      if (Math.max(Math.abs(s.x - x), Math.abs(s.y - y)) > 3) continue;
      if (s.p.foot.x + s.p.foot.y <= p.foot.x + p.foot.y) {
        // What stands in front of a summit stays under it, so the summit rises out of the range.
        p.height = Math.min(p.height, f(s.p.height * f(0.85)));
        continue;
      }
      const o = outline(p);
      // A lesser peak hidden whole behind a summit's body is not drawn.
      if ([o.left, o.right, o.apex].every((q) => inTriangle(q, s.o.left, s.o.apex, s.o.right))) {
        peaks.delete(key);
        break;
      }
    }
  }
  return peaks;
}
export function peakAt(map: WorldMap, x: number, y: number): Peak | undefined {
  let layout = layouts.get(map);
  if (!layout) {
    layout = { print: terrainPrint(map), area: areaKey(map), peaks: new Map() };
    layout.peaks = layOut(map);
    layouts.set(map, layout);
  }
  return layout.peaks.get(y * map.width() + x);
}
/** One cubic piece of an outline: from, two controls, to. */
type Piece = readonly [Point, Point, Point, Point];
/** A point of an outline; a corner stays sharp, any other point is passed through smoothly. */
type Knot = { x: number; y: number; corner?: boolean };
/** Smooth cubics through an open run of knots; its two ends are corners. */
function chain(knots: readonly Knot[]): Piece[] {
  const out: Piece[] = [],
    n = knots.length,
    k = f(1 / 6);
  for (let i = 0; i + 1 < n; i++) {
    const a = knots[i],
      b = knots[i + 1],
      before = knots[Math.max(0, i - 1)],
      after = knots[Math.min(n - 1, i + 2)],
      sharpA = a.corner || i === 0,
      sharpB = b.corner || i + 2 === n;
    out.push([
      { x: a.x, y: a.y },
      sharpA ? { x: a.x, y: a.y } : { x: f(a.x + f(f(b.x - before.x) * k)), y: f(a.y + f(f(b.y - before.y) * k)) },
      sharpB ? { x: b.x, y: b.y } : { x: f(b.x - f(f(after.x - a.x) * k)), y: f(b.y - f(f(after.y - a.y) * k)) },
      { x: b.x, y: b.y },
    ]);
  }
  return out;
}
const reversed = (pieces: readonly Piece[]): Piece[] => pieces.map(([a, b, c, d]): Piece => [d, c, b, a]).reverse();
const at = (q: Piece, t: number): Point => {
  const u = 1 - t;
  return {
    x: f(u * u * u * q[0].x + 3 * u * u * t * q[1].x + 3 * u * t * t * q[2].x + t * t * t * q[3].x),
    y: f(u * u * u * q[0].y + 3 * u * u * t * q[1].y + 3 * u * t * t * q[2].y + t * t * t * q[3].y),
  };
};
/** The part of a run going down from its top that lies above a screen height, ending where it first gets there. */
function downTo(pieces: readonly Piece[], y: number): Piece[] {
  const out: Piece[] = [];
  for (const q of pieces) {
    if (q[3].y < y) {
      out.push(q);
      continue;
    }
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (at(q, mid).y < y) lo = mid;
      else hi = mid;
    }
    // The first half of the piece by de Casteljau.
    const t = hi,
      ab = lerp(q[0], q[1], t),
      bc = lerp(q[1], q[2], t),
      cd = lerp(q[2], q[3], t),
      abc = lerp(ab, bc, t),
      bcd = lerp(bc, cd, t);
    out.push([q[0], ab, abc, lerp(abc, bcd, t)]);
    return out;
  }
  return out;
}
function trace(shape: ShapeNode, ...runs: (readonly Piece[])[]): void {
  let first = true;
  for (const run of runs)
    for (const [a, b, c, d] of run) {
      if (first) shape.moveTo(a.x, a.y);
      first = false;
      shape.cubicTo(b.x, b.y, c.x, c.y, d.x, d.y);
    }
  if (!first) shape.close();
}
export class PeakBatch {
  // Rock in shade, lit rock over it, snow in shade, lit snow over it; basalt in shade and lit.
  private parts = Array.from({ length: 6 }, () => new ShapeNode());
  private snowy: boolean;
  private ash: boolean;
  // The shading span grows with the peak, so a summit and a foot keep their colours.
  private span = 130;
  constructor(climate: Climate) {
    this.snowy = climate.snow > f(0.3);
    this.ash = this.snowy && isAsh(climate);
  }
  /** Height above which rock carries snow; lower in a snowy climate. */
  private get snowLine(): number {
    return this.snowy ? 85 : 132;
  }
  /**
   * One peak: a skyline of smooth cubics, each slope flaring a little at its foot and swelling into a shoulder below
   * the top. Only a summit's rock breaks to a point; any lesser top is rounded off. Some summits carry a second top
   * past a shallow saddle, and some slopes a bench partway up. A ridge falls from the top to the front of the foot
   * with the lit face to its left. The whole peak is laid in its shade and the lit face over it, so no seam shows
   * between them; the snow is laid the same way, its lower edge an uneven swell down the gullies.
   */
  add(peak: PeakShape): void {
    const b = project(peak.foot.x, peak.foot.y),
      height = peak.height ?? f(100 + f(160 * peak.rise)),
      half = peak.half ?? Math.max(lowHalf(peak.rise), f(height * f(0.55))),
      drop = peak.drop ?? f(half * f(0.26)),
      summit = !!peak.summit,
      seed = Math.trunc(f(f(b.x * 7) + f(b.y * 13))),
      r = (k: number) => hash01(seed, k, 1, 72),
      p = (u: number, v: number): Point => ({ x: f(b.x + f(u * half)), y: f(b.y - f(v * height)) }),
      top = Math.max(f(-0.35), Math.min(f(0.35), f(f(peak.lean) * f(0.6)))),
      apex = p(top, 1),
      /**
       * One rising stretch of a flank (`side` -1 left, 1 right), from `low` up to `high`. At its low end it leaves a
       * foot with a slight flare or a bench level; at its high end it meets a point with a swell under it, or comes
       * in level to round off a top or a bench.
       */
      climb = (low: Point, high: Point, side: number, from: 'foot' | 'level', to: 'point' | 'level', k: number, soft = 1): Piece => {
        const dx = f(high.x - low.x),
          dy = f(high.y - low.y),
          length = Math.hypot(dx, dy),
          nx = f(f(-side * dy) / length),
          ny = f(f(side * dx) / length),
          flare = f(length * f(-0.02 - 0.03 * r(k))),
          swell = f(length * f(summit ? f(0.03 + 0.05 * r(k + 1)) : f(0.08 + 0.05 * r(k + 1)))),
          round = f(f(half * f(0.2 + 0.12 * r(k + 2))) * soft);
        return [
          low,
          from === 'foot'
            ? { x: f(f(low.x + f(dx * f(0.36))) + f(nx * flare)), y: f(f(low.y + f(dy * f(0.36))) + f(ny * flare)) }
            : { x: f(low.x + f(dx * f(0.4))), y: low.y },
          to === 'point'
            ? { x: f(f(high.x - f(dx * f(0.3))) + f(nx * swell)), y: f(f(high.y - f(dy * f(0.3))) + f(ny * swell)) }
            : { x: f(high.x + f(side * round)), y: f(high.y + f(height * f(0.02))) },
          high,
        ];
      },
      saddle = (from: Point, to: Point): Piece => {
        const dx = f(to.x - from.x),
          dip = f(height * f(0.06 + 0.04 * r(17)));
        return [from, { x: f(from.x + f(dx * f(0.3))), y: f(from.y + dip) }, { x: f(to.x - f(dx * f(0.3))), y: f(to.y + dip) }, to];
      },
      // A flank from its foot up to the top, with a second top or a bench on it if it has one; listed upward.
      flank = (side: number, twin: boolean, bench: boolean): Piece[] => {
        const foot = p(side, 0);
        if (twin) {
          const second = p(f(top + f(side * f(0.3 + 0.1 * r(15)))), f(0.88 + 0.05 * r(16)));
          return [climb(foot, second, side, 'foot', 'point', 3 + side), side < 0 ? saddle(second, apex) : reversed([saddle(apex, second)])[0]];
        }
        if (bench) {
          const t = f(0.45 + 0.15 * r(20 + side)),
            along = lerp(foot, apex, t),
            out = f(half * f(0.03 + 0.04 * r(22 + side))),
            knee = { x: f(along.x + f(side * out)), y: f(along.y - f(out * f(0.6))) };
          return [climb(foot, knee, side, 'foot', 'level', 3 + side, 0.45), climb(knee, apex, side, 'level', 'point', 6 + side)];
        }
        return [climb(foot, apex, side, 'foot', 'point', 3 + side)];
      },
      twinSide = summit && r(1) < f(0.4) ? (top > 0 ? -1 : 1) : 0,
      benchSide = (summit ? r(2) < f(0.7) : height > 150 && r(2) < f(0.35)) ? (r(19) < f(0.5) ? -1 : 1) : 0,
      rise = flank(-1, twinSide < 0, benchSide < 0 && twinSide >= 0),
      fall = reversed(flank(1, twinSide > 0, benchSide > 0 && twinSide <= 0)),
      front = { x: f(b.x + f(half * f(0.26 + 0.12 * r(24)))), y: f(b.y + drop) },
      // A rounded top turns its ridge away down the shaded side first, so the crown never curls over like a wave.
      ridge = chain([
        apex,
        ...(summit ? [] : [{ x: f(apex.x + f(half * f(0.14 + 0.06 * r(23)))), y: f(apex.y + f(height * f(0.16))) }]),
        { x: f(f(f(apex.x + front.x) / 2) + f(f(r(18) - 0.3) * f(half * f(0.2)))), y: f(b.y - f(height * f(0.45))) },
        front,
      ]),
      end = p(1, 0),
      start = p(-1, 0),
      // The foot bulges forward to the front of the ridge, so the peak sits on its ground.
      under: Piece = [end, { x: f(b.x + f(half * f(0.72))), y: f(b.y + f(drop * f(0.8))) }, { x: f(front.x + f(half * f(0.3))), y: front.y }, front],
      underLit: Piece = [front, { x: f(front.x - f(half * f(0.34))), y: front.y }, { x: f(b.x - f(half * f(0.74))), y: f(b.y + f(drop * f(0.8))) }, start],
      volcanic = peak.volcanic,
      shade = this.parts[volcanic ? 4 : 0],
      lit = this.parts[volcanic ? 5 : 1];
    this.span = Math.max(this.span, height);
    trace(shade, rise, fall, [under, underLit]);
    trace(lit, rise, ridge, [underLit]);
    if (volcanic) return;
    const share = Math.min(f(0.42), Math.max(summit ? f(0.24) : 0, f(f(height - this.snowLine) / height)));
    if (share < f(0.12)) return;
    // Snow lies lower on the shaded face and runs farthest down the ridge.
    const line = (k: number) => f(apex.y + f(height * k)),
      litCut = downTo(reversed(rise), line(f(share * f(0.88 + 0.2 * r(30))))),
      ridgeCut = downTo(ridge, line(f(share + f(0.03 + 0.05 * r(31))))),
      shadeCut = downTo(fall, line(f(share * f(1.02 + 0.2 * r(32))))),
      edgeLeft = litCut[litCut.length - 1][3],
      edgeRidge = ridgeCut[ridgeCut.length - 1][3],
      edgeRight = shadeCut[shadeCut.length - 1][3],
      // As deep as a fifth of the narrower face is wide, so a tongue is never a thin drip.
      tongue = Math.min(f(height * f(0.08)), f(Math.min(f(edgeRidge.x - edgeLeft.x), f(edgeRight.x - edgeRidge.x)) * f(0.2))),
      // Broad tongues lie down the gullies, each its own length and leaning the way its face falls.
      wave = (a: Point, b: Point, t: number, depth: number, out: number): Knot => {
        const q = lerp(a, b, t);
        return { x: f(q.x + f(out * depth)), y: f(q.y + f(tongue * depth)) };
      },
      litEdge: Knot[] = [{ ...edgeLeft, corner: true }];
    if (summit) litEdge.push(wave(edgeLeft, edgeRidge, f(0.28 + 0.1 * r(33)), f(0.4 + 0.9 * r(34)), f(-tongue * f(0.25))));
    litEdge.push(
      wave(edgeLeft, edgeRidge, summit ? f(0.55 + 0.08 * r(35)) : f(0.4 + 0.2 * r(35)), f(-0.5 + 0.5 * r(36)), 0),
      wave(edgeLeft, edgeRidge, f(0.8 + 0.06 * r(37)), f(0.3 + 1.1 * r(38)), f(-tongue * f(0.15))),
      { ...edgeRidge },
    );
    const edge = chain([
        ...litEdge,
        wave(edgeRidge, edgeRight, f(0.3 + 0.15 * r(39)), f(-0.4 + 0.5 * r(40)), 0),
        wave(edgeRidge, edgeRight, f(0.62 + 0.12 * r(41)), f(0.3 + 1.0 * r(42)), f(tongue * f(0.2))),
        { ...edgeRight, corner: true },
      ]),
      upLeft = reversed(litCut);
    trace(this.parts[2], upLeft, shadeCut, reversed(edge));
    trace(this.parts[3], upLeft, ridgeCut, reversed(edge.slice(0, litEdge.length - 1)));
  }
  /** The painted parts, in drawing order; `base` is the foot's screen row. */
  finish(base: number): ShapeNode[] {
    const [shade, lit, snowShade, snowLit, basaltShade, basaltLit] = this.parts,
      span = this.span;
    verticalShade(shade, rockShade, f(base - span), f(base + 10), f(1.3), f(0.7));
    verticalShade(lit, rockLit, f(base - span), f(base + 10), f(1.3), f(0.7));
    // Muspell's lying ash (`ash-lies.ts`) caps the peaks in place of snow.
    const ash = this.ash;
    fill(snowShade, opaque(ash ? palette.ashDrift.shade : palette.rime.shade));
    fill(snowLit, opaque(ash ? palette.ashDrift.lit : palette.rime.lit));
    verticalShade(basaltShade, palette.ash.shade, f(base - span), f(base + 10), f(1.25), f(0.75));
    verticalShade(basaltLit, palette.ash.lit, f(base - span), f(base + 10), f(1.25), f(0.75));
    const drawn = this.parts.filter((part) => part.commands.length > 0);
    this.parts = [];
    this.span = 130;
    return drawn;
  }
}
