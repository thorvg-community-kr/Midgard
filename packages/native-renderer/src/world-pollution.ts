// Polluted ground, as it is seen: the living green of the play area browned where the creatures of the thought have
// walked (`pollution.ts` in the engine), as the browned wild ground beyond the rim is: its lit tone at the edge of a
// patch and its shade in the heart of a wide one, smooth uneven outlines, no flowers on it (it lies over them).
//
// Cost: the engine's coarse grid is cut into bands of a few rows of cells, each band drawn as its own two shapes and
// drawn again only when a cell that reaches into it has changed, at most a few times a second while it eases. A cell
// that browns or lives again eases there over a moment, so a patch swells out of the ground or melts back into the
// green instead of popping; with reduced motion it changes at once.
import { palette, mixTone } from '../../content/src/midgard-palette';
import type { Climate } from '../../engine/src/climate';
import { pollutionRules, type Pollution } from '../../engine/src/pollution';
import { shoreLife } from '../../engine/src/shore-life';
import type { Town } from '../../engine/src/town';
import type { Point } from '../../engine/src/geometry';
import { Layer, Terrain } from '../../engine/src/world-types';
import { fieldRegion, noise } from './field-contour';
import { Rings } from './outline-rings';
import { SceneNode, ShapeNode } from './paint';
import { groundColor } from './terrain-painter';
import { opaque } from './vector-paint';

export const pollutionLook = {
  /** Samples of the field a tile. */
  resolution: 2,
  /** Where a patch's edge lies on the field of its cells' levels (a lone cell's middle is 0.56, a wide patch 1). */
  edge: 0.3,
  /** Where its darker heart begins: only a patch of more than a line of cells has one. */
  heart: 0.8,
  /** How far the noise moves both outlines, on the field's scale, and how fine it is, in waves a tile. */
  uneven: 0.12,
  grain: 0.45,
  /** Seconds a cell takes to brown or to live again, and the levels a cell that browns or lives again starts from. */
  ease: 0.9,
  browns: 0.35,
  lives: 0.75,
  /** Rows of cells a band holds, and the least seconds between two drawings of one band while its cells ease. */
  band: 3,
  redraw: 0.12,
  /** Tiles a band reaches over each neighbour, so that the cut between two never shows. */
  overlap: 1,
  /** Tiles between two points the outline's curve passes through, at the least. */
  spacing: 0.4,
};

/**
 * Which bands of the grid are to be drawn again, and the level each cell is shown at: a pure record of the picture's
 * state, with no paint, so that what a change costs can be checked on its own.
 */
export class PollutionBands {
  columns = 0;
  rows = 0;
  /** The level each cell is shown at, easing toward its state. */
  shown = new Float32Array();
  /** The engine's `rowRevision` last seen for each row. */
  seen = new Uint32Array();
  /** The cells still easing. */
  moving: number[] = [];
  private easing = new Uint8Array();
  /** For each band: drawn since its cells last moved, and when it was last drawn. */
  stale = new Uint8Array();
  drawnAt = new Float64Array();
  last = -1;
  constructor(ground: Pollution) {
    this.columns = ground.columns;
    this.rows = ground.rows;
    const cells = ground.columns * ground.rows,
      bands = Math.ceil(ground.rows / pollutionLook.band);
    this.shown = Float32Array.from(ground.polluted);
    this.seen = Uint32Array.from(ground.rowRevision);
    this.easing = new Uint8Array(cells);
    this.stale = new Uint8Array(bands).fill(1);
    this.drawnAt = new Float64Array(bands).fill(-Infinity);
  }
  get bands(): number {
    return this.stale.length;
  }
  /**
   * Marks the bands whose field a change in `row` reaches: a sample blends the cells a row round it, and a band's
   * samples reach a tile (half a row) past its own rows, so a change reaches the bands holding rows two away.
   */
  private touch(row: number): void {
    for (let r = Math.max(0, row - 2); r <= Math.min(this.rows - 1, row + 2); ++r) this.stale[Math.floor(r / pollutionLook.band)] = 1;
  }
  /** Takes in the engine's changes and eases the cells by `seconds`; at once with `instant`. */
  step(ground: Pollution, seconds: number, instant: boolean): void {
    const { columns } = this;
    for (let row = 0; row < this.rows; ++row) {
      if (ground.rowRevision[row] === this.seen[row]) continue;
      this.seen[row] = ground.rowRevision[row];
      for (let cell = row * columns; cell < (row + 1) * columns; ++cell)
        if (!this.easing[cell] && this.shown[cell] !== ground.polluted[cell]) {
          // Browning starts where a lone cell would just begin to show, and living again a little below a wide
          // patch's full level, so either is seen at once and nothing jumps.
          if (ground.polluted[cell]) this.shown[cell] = Math.max(this.shown[cell], pollutionLook.browns);
          else this.shown[cell] = Math.min(this.shown[cell], pollutionLook.lives);
          this.easing[cell] = 1;
          this.moving.push(cell);
        }
    }
    const by = instant ? 1 : Math.max(0, seconds) / pollutionLook.ease;
    let kept = 0;
    for (const cell of this.moving) {
      const goal = ground.polluted[cell],
        now = this.shown[cell],
        next = goal ? Math.min(1, now + by) : Math.max(0, now - by);
      if (next !== now) {
        this.shown[cell] = next;
        this.touch(Math.floor(cell / columns));
      }
      if (next === goal) this.easing[cell] = 0;
      else this.moving[kept++] = cell;
    }
    this.moving.length = kept;
  }
  /** The bands to draw now: stale, and not drawn within the last `redraw` seconds. */
  due(at: number): number[] {
    const due: number[] = [];
    for (let band = 0; band < this.stale.length; ++band) if (this.stale[band] && at - this.drawnAt[band] >= pollutionLook.redraw) due.push(band);
    return due;
  }
  drawn(band: number, at: number): void {
    this.stale[band] = 0;
    this.drawnAt[band] = at;
  }
}

/** The picture of a town's polluted ground, kept by the renderer. */
export class PollutionPicture {
  readonly edges = new SceneNode();
  readonly hearts = new SceneNode();
  town: object | null = null;
  key = '';
  climate = -1;
  bands: PollutionBands | null = null;
  private edgeShapes: ShapeNode[] = [];
  private heartShapes: ShapeNode[] = [];
  /** Where the patches may lie at all, for every sample of the field: the play area's land, short of the sand and the sea. */
  private limit = new Float32Array();
  private nx = 0;
  private ny = 0;
  private x0 = 0;
  private y0 = 0;
  private salt = 0;
  private map: ReturnType<Town['map']> | null = null;
  /** Bands drawn and the milliseconds it took, for the studies. */
  builds = 0;
  buildMs = 0;
  constructor(readonly layer: SceneNode) {
    layer.add(this.edges).add(this.hearts);
  }
  clear(): void {
    this.edges.remove();
    this.hearts.remove();
    this.edgeShapes = [];
    this.heartShapes = [];
    this.bands = null;
    this.key = '';
  }
  private layOut(town: Town, ground: Pollution): void {
    this.clear();
    this.town = town;
    this.key = ground.key;
    this.climate = -1;
    this.bands = new PollutionBands(ground);
    const map = town.map(),
      camp = map.camp(),
      res = pollutionLook.resolution,
      margin = pollutionLook.overlap;
    this.x0 = ground.left - margin;
    this.y0 = ground.top - margin;
    this.nx = (ground.columns * pollutionRules.cell + 2 * margin) * res;
    this.ny = (ground.rows * pollutionRules.cell + 2 * margin) * res;
    this.salt = map.seed() ^ 0x5011;
    this.map = map;
    this.limit = new Float32Array((this.nx + 1) * (this.ny + 1));
    for (let j = 0; j <= this.ny; ++j)
      for (let i = 0; i <= this.nx; ++i) {
        const x = this.x0 + i / res,
          y = this.y0 + j / res;
        this.limit[j * (this.nx + 1) + i] = Math.min(map.value(Layer.Land, { x, y }) - 0.06, shoreLife(camp, x, y) - 0.2);
      }
    for (let band = 0; band < this.bands.bands; ++band) {
      const edge = new ShapeNode(),
        heart = new ShapeNode();
      this.edgeShapes.push(edge);
      this.heartShapes.push(heart);
      this.edges.add(edge);
      this.hearts.add(heart);
    }
  }
  /** The field of the shown levels at a sample: a smooth (quadratic B-spline) blend of the cells round it. */
  private level(ground: Pollution, shown: Float32Array, x: number, y: number): number {
    const size = pollutionRules.cell,
      u = (x - ground.left) / size - 0.5,
      v = (y - ground.top) / size - 0.5,
      cx = Math.round(u),
      cy = Math.round(v),
      fx = u - cx,
      fy = v - cy,
      wx0 = 0.5 * (0.5 - fx) ** 2,
      wx1 = 0.75 - fx * fx,
      wx2 = 0.5 * (0.5 + fx) ** 2,
      wy = [0.5 * (0.5 - fy) ** 2, 0.75 - fy * fy, 0.5 * (0.5 + fy) ** 2];
    let sum = 0;
    for (let k = 0; k < 3; ++k) {
      const row = cy - 1 + k;
      if (row < 0 || row >= ground.rows) continue;
      const at = row * ground.columns;
      let across = 0;
      if (cx - 1 >= 0 && cx - 1 < ground.columns) across += wx0 * shown[at + cx - 1];
      if (cx >= 0 && cx < ground.columns) across += wx1 * shown[at + cx];
      if (cx + 1 >= 0 && cx + 1 < ground.columns) across += wx2 * shown[at + cx + 1];
      sum += wy[k] * across;
    }
    return sum;
  }
  /** Draws one band again: the samples of its rows of cells and a tile past them on each side. */
  private draw(ground: Pollution, band: number): void {
    const bands = this.bands!,
      res = pollutionLook.resolution,
      size = pollutionRules.cell,
      first = band * pollutionLook.band,
      last = Math.min(ground.rows, first + pollutionLook.band),
      // The band's rows of samples, a tile over its neighbours, within the whole grid.
      j0 = Math.max(0, (first * size + pollutionLook.overlap - pollutionLook.overlap) * res),
      j1 = Math.min(this.ny, (last * size + 2 * pollutionLook.overlap) * res),
      ny = j1 - j0,
      nx = this.nx,
      stride = nx + 1,
      edge = new Float32Array(stride * (ny + 1)),
      heart = new Float32Array(stride * (ny + 1));
    let any = false;
    for (let j = 0; j <= ny; ++j)
      for (let i = 0; i <= nx; ++i) {
        const x = this.x0 + i / res,
          y = this.y0 + (j0 + j) / res,
          limit = this.limit[(j0 + j) * stride + i];
        if (limit <= 0) {
          edge[j * stride + i] = heart[j * stride + i] = -1;
          continue;
        }
        const level = this.level(ground, bands.shown, x, y);
        if (level <= 0.05) {
          edge[j * stride + i] = heart[j * stride + i] = -1;
          continue;
        }
        any = true;
        edge[j * stride + i] = Math.min(level + this.wobble(x, y, 0) - pollutionLook.edge, limit);
        heart[j * stride + i] = Math.min(level + this.wobble(x, y, 1) - pollutionLook.heart, limit - 0.05);
      }
    const top = this.y0 + j0 / res,
      bottom = this.y0 + j1 / res,
      // The cuts that a neighbour's band covers: the grid's own top and bottom are no cuts.
      cuts = { top: j0 > 0 ? top : NaN, bottom: j1 < this.ny ? bottom : NaN };
    // Where an outline runs into a cut it leaves along the field's own contour, so the band beside it, which draws
    // the same stretch through the same crossings, lies on it: the seam between two bands shows no corner.
    const map = this.map!,
      camp = map.camp(),
      along = (heartOf: boolean) => (p: Point): Point => {
        const at = (x: number, y: number) =>
          Math.min(
            this.level(ground, bands.shown, x, y) + this.wobble(x, y, heartOf ? 1 : 0) - (heartOf ? pollutionLook.heart : pollutionLook.edge),
            Math.min(map.value(Layer.Land, { x, y }) - 0.06, shoreLife(camp, x, y) - 0.2) - (heartOf ? 0.05 : 0),
          );
        const h = 0.05,
          gx = at(p.x + h, p.y) - at(p.x - h, p.y),
          gy = at(p.x, p.y + h) - at(p.x, p.y - h),
          n = Math.hypot(gx, gy) || 1;
        return { x: -gy / n, y: gx / n };
      };
    // The rows where bands are cut: a band's top, and its bottom two overlaps further down.
    const period = pollutionLook.band * size,
      pinned = (p: Point) => {
        const r = (((p.y - this.y0) % period) + period) % period;
        return r === 0 || r === 2 * pollutionLook.overlap;
      };
    smooth(this.edgeShapes[band].reset(), any ? edge : null, nx, ny, this.x0, top, cuts, along(false), pinned);
    smooth(this.heartShapes[band].reset(), any ? heart : null, nx, ny, this.x0, top, cuts, along(true), pinned);
  }
  /** The unevenness of an outline at a point: the edge's (0) and the heart's (1) are two noises. */
  private wobble(x: number, y: number, which: number): number {
    const grain = pollutionLook.grain * (which ? 1.6 : 1);
    return (noise(x * grain, y * grain, this.salt + which * 7) - 0.5) * 2 * pollutionLook.uneven;
  }
  update(town: Town, climate: Readonly<Climate>, climateKey: number, seconds: number, instant: boolean): void {
    const ground = town.pollution;
    if (!ground.key) {
      if (this.key) this.clear();
      return;
    }
    if (town !== this.town || ground.key !== this.key) this.layOut(town, ground);
    const bands = this.bands!;
    bands.step(ground, bands.last < 0 ? 0 : Math.min(0.25, seconds - bands.last), instant);
    bands.last = seconds;
    for (const band of bands.due(seconds)) {
      const t0 = performance.now();
      this.draw(ground, band);
      bands.drawn(band, seconds);
      ++this.builds;
      this.buildMs += performance.now() - t0;
    }
    if (climateKey !== this.climate) {
      this.climate = climateKey;
      // The two tones of the wild ground beyond the rim, as the season has them.
      const lit = opaque(groundColor(Terrain.Meadow, 1, climate, 0)),
        shade = opaque(mixTone(groundColor(Terrain.Grass, 1, climate, 0), palette.wild.shade, 0.35));
      for (const shape of this.edgeShapes) shape.fill(...lit);
      for (const shape of this.heartShapes) shape.fill(...shade);
    }
  }
}

const rings = new Rings();
/**
 * Fills `shape` with the smooth outline of where `field` is positive. Runs of the outline along a cut of the band
 * stay straight (the neighbour's band covers them); every other run is a smooth curve through the field's crossings.
 */
function smooth(
  shape: ShapeNode,
  field: Float32Array | null,
  nx: number,
  ny: number,
  x0: number,
  y0: number,
  cuts: { top: number; bottom: number },
  along: (p: Point) => Point,
  pinned: (p: Point) => boolean,
): void {
  if (!field) return;
  const step = 1 / pollutionLook.resolution;
  fieldRegion(rings.clear(), field, nx, ny, x0, y0, step, step);
  const onCut = (p: Point) => p.y === cuts.top || p.y === cuts.bottom;
  let from = 0;
  for (let ring = 0; ring < rings.count; ++ring) {
    const size = rings.sizes[ring],
      points: Point[] = [];
    for (let k = 0; k < size; ++k) points.push({ x: rings.points[(from + k) * 2], y: rings.points[(from + k) * 2 + 1] });
    from += size;
    const cut = points.findIndex(onCut);
    if (cut < 0) {
      const kept = thinned(points, true, pinned);
      if (kept.length >= 3) curve(shape, kept, true);
      continue;
    }
    // From a point on a cut: straight along the cut, a curve through each run between two cuts.
    const order = points.slice(cut).concat(points.slice(0, cut), [points[cut]]);
    shape.moveTo(order[0].x, order[0].y);
    let run: Point[] = [order[0]];
    for (let k = 1; k < order.length; ++k) {
      run.push(order[k]);
      if (!onCut(order[k])) continue;
      if (run.length === 2) shape.lineTo(order[k].x, order[k].y);
      else {
        const kept = thinned(run, false, pinned),
          a = kept[0],
          b = kept[kept.length - 1],
          leave = along(a),
          arrive = along(b),
          // The contour's way at each end, turned to run into the curve.
          sign = (t: Point, from: Point, to: Point) => (t.x * (to.x - from.x) + t.y * (to.y - from.y) < 0 ? -1 : 1),
          ls = sign(leave, a, kept[1]),
          as = sign(arrive, b, kept[kept.length - 2]);
        curve(shape, kept, false, { x: leave.x * ls, y: leave.y * ls }, { x: arrive.x * as, y: arrive.y * as });
      }
      run = [order[k]];
    }
    shape.close();
  }
}
/**
 * Drops crossings that lie nearer than `spacing` to the one kept before: they would kink the curve and cost cubics.
 * A crossing on a row where some band is cut is always kept, so both bands' curves pass through it.
 */
function thinned(points: readonly Point[], closed: boolean, pinned: (p: Point) => boolean): Point[] {
  const least = pollutionLook.spacing,
    kept: Point[] = [points[0]],
    near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < least;
  let held = pinned(points[0]);
  for (let k = 1; k < points.length; ++k) {
    const p = points[k],
      end = !closed && k === points.length - 1,
      fixed = end || pinned(p);
    if (!fixed && near(p, kept[kept.length - 1])) continue;
    if (fixed && kept.length > 1 && !held && near(p, kept[kept.length - 1])) kept.pop();
    kept.push(p);
    held = fixed;
  }
  if (closed && kept.length > 3 && !held && near(kept[0], kept[kept.length - 1])) kept.pop();
  return kept;
}
/**
 * The Catmull-Rom curve through `points` as cubics, closed or from the first to the last; an open run's ends leave
 * along `leave` and arrive along `arrive` where they are given, else straight toward their neighbours. Refitting it
 * with fewer cubics (`outline-fit.ts`) cost twenty times the drawing of a band for a sixth fewer cubics.
 */
function curve(shape: ShapeNode, points: readonly Point[], closed: boolean, leave?: Point, arrive?: Point): void {
  const n = points.length,
    at = closed ? (i: number) => points[(i + n) % n] : (i: number) => points[Math.max(0, Math.min(n - 1, i))];
  if (closed) shape.moveTo(points[0].x, points[0].y);
  for (let i = 0; i < (closed ? n : n - 1); ++i) {
    const p0 = at(i - 1),
      p1 = at(i),
      p2 = at(i + 1),
      p3 = at(i + 2),
      span = Math.hypot(p2.x - p1.x, p2.y - p1.y) / 3;
    let ax = p1.x + (p2.x - p0.x) / 6,
      ay = p1.y + (p2.y - p0.y) / 6,
      bx = p2.x - (p3.x - p1.x) / 6,
      by = p2.y - (p3.y - p1.y) / 6;
    if (!closed && i === 0 && leave) ((ax = p1.x + leave.x * span), (ay = p1.y + leave.y * span));
    if (!closed && i === n - 2 && arrive) ((bx = p2.x + arrive.x * span), (by = p2.y + arrive.y * span));
    shape.cubicTo(ax, ay, bx, by, p2.x, p2.y);
  }
  if (closed) shape.close();
}
