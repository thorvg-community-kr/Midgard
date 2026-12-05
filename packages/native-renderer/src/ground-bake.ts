// The ground's still outlines drawn from pictures of themselves. The ground is a couple of hundred flat bands in view
// (land, meadow, forest, the living shore's steps, cliffs), and ThorVG walked and drew every one of them every frame
// although none of them moves. Here the run of them that never moves is rasterised once, in square tiles of the
// world at the texels a pixel the screen shows, and the tiles are drawn in their place: a picture costs nothing to
// draw again or to move. The drifting water under them and over them stays outlines. A tile is made again only when
// the ground's tones change (snow, the season), the zoom leaves the density it was made at, or it was made where the
// ground's culling (`ground-viewport.ts`) had cut the bands short. Until every tile in view is ready, the outlines show.
import { type Command, PictureNode, SceneNode, ShapeNode, type Matrix } from './paint';

export const groundBakeRules = {
  /** Texels a side of a tile. */
  tile: 512,
  /** Milliseconds a frame spent making tiles at most (one tile is always made when one is wanted). */
  budget: 4,
  /** A tile is kept while the screen shows it at no more than this many of its texels a pixel, or this many fewer. */
  keep: [0.92, 1.12] as const,
  /** Tiles kept at most; past it those farthest from the view are let go. */
  most: 48,
  /** Tiles past the view on each side made ahead, so a walk does not uncover outlines. */
  ahead: 1,
  /** Seconds of steady density before baking at a new zoom or render resolution. */
  settle: 0.12,
};

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Band {
  shape: ShapeNode;
  /** The band's matrix into the ground layer (a scene's child carries the scene's). */
  m: Matrix;
  /** The last contour sent to the baking canvas. Culling may replace it as the view moves. */
  pathVersion: number;
  path?: Path2D;
  /** World pixels it covers, or null when it has no outline. */
  box: Box | null;
}
interface Tile {
  picture: PictureNode;
  density: number;
  /** The ground's look it was made from. */
  look: number;
  /** World pixels whose bands were whole when it was made: outside them a band may have been cut to a chord. */
  exact: Box;
}
type Affine = [number, number, number, number, number, number];
const times = (a: Affine, b: Matrix): Affine => [
  a[0] * b[0] + a[1] * b[3],
  a[0] * b[1] + a[1] * b[4],
  a[0] * b[2] + a[1] * b[5] + a[2],
  a[3] * b[0] + a[4] * b[3],
  a[3] * b[1] + a[4] * b[4],
  a[3] * b[2] + a[4] * b[5] + a[5],
];
const unmoved = (m: Matrix): boolean => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 0 && m[4] === 1 && m[5] === 0;
/** Whether ThorVG would draw `node` as a plain opaque fill this bake can copy. */
function plain(node: ShapeNode | SceneNode): boolean {
  if (node.masking || node.blending !== 'normal' || (node.alpha !== 0 && node.alpha !== 255)) return false;
  if (node instanceof SceneNode) return !node.shade && !node.clipper && node.children.every((c) => (c instanceof ShapeNode || c instanceof SceneNode) && unmoved(c.matrix) && plain(c));
  return !node.clipper && !node.gradient && !node.rings && !node.curves && !node.dash && !(node.strokeColor && node.width);
}

let canvas: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
let drawable = typeof OffscreenCanvas !== 'undefined';

export class GroundBake {
  /** The still bands, moved here from the ground in their order: hidden while the tiles show. */
  readonly group = new SceneNode();
  /** The tiles, in world pixels (the ground layer's matrix undone). */
  private readonly tiles = new SceneNode();
  private readonly bands: Band[] = [];
  private readonly made = new Map<string, Tile>();
  private shown = false;
  private density = 0;
  private changedAt = -Infinity;

  /** `moving` are the bands that drift (water, lava): matrix or not (reduced motion parks them), never baked. */
  constructor(private readonly ground: SceneNode, moving: ReadonlySet<object> = new Set()) {
    const kids = ground.children,
      still = (node: SceneNode['children'][number]) =>
        unmoved(node.matrix) && !moving.has(node) && !(node instanceof SceneNode && hasMoving(node, moving));
    // The bands under the drifting water run up to the next band that drifts: that run is still.
    let start = 0;
    while (start < kids.length && !still(kids[start])) start++;
    let end = start;
    while (
      end < kids.length &&
      still(kids[end]) &&
      (kids[end] instanceof ShapeNode || kids[end] instanceof SceneNode) &&
      plain(kids[end] as ShapeNode | SceneNode)
    )
      end++;
    if (end - start < 8 || !drawable) return;
    const run = kids.slice(start, end);
    this.group.children = run;
    const g = ground.matrix,
      det = g[0] * g[4] - g[1] * g[3];
    if (!det) return;
    // World pixels into the ground layer's units: the inverse of its matrix.
    this.tiles.transform([
      g[4] / det, -g[1] / det, (g[1] * g[5] - g[4] * g[2]) / det,
      -g[3] / det, g[0] / det, (g[3] * g[2] - g[0] * g[5]) / det,
      0, 0, 1,
    ]);
    this.tiles.opacity(0);
    ground.children = [...kids.slice(0, start), this.group, this.tiles, ...kids.slice(end)];
    ground.bands = undefined;
    ground.version++;
    const toWorld: Affine = [g[0], g[1], g[2], g[3], g[4], g[5]];
    const collect = (node: ShapeNode | SceneNode, m: Affine) => {
      if (node instanceof SceneNode) for (const child of node.children) collect(child as ShapeNode | SceneNode, times(m, child.matrix));
      else this.bands.push({ shape: node, m: [m[0], m[1], m[2], m[3], m[4], m[5], 0, 0, 1], pathVersion: -1, box: null });
    };
    for (const node of run) collect(node as ShapeNode | SceneNode, toWorld);
  }

  /** The look of the bands: their fills and their switching on and off for anything but the culling. */
  private look(): number {
    let look = 0;
    for (let i = 0; i < this.bands.length; i++) look = (look * 31 + this.bands[i].shape.styleVersion) | 0;
    return look;
  }

  /**
   * Shows the tiles in place of the bands when every tile over `view` (world pixels) is ready for `pixels` texels a
   * world pixel; makes what is missing within the budget. `exact` is the area the culling keeps the bands whole in.
   */
  update(view: Box, pixels: number, exact: Box | undefined, seconds: number): void {
    if (!this.bands.length) return;
    if (!exact || !drawable) return this.show(false);
    if (this.density !== pixels) {
      if (this.density) this.changedAt = seconds;
      this.density = pixels;
    }
    const settled = seconds < this.changedAt || seconds - this.changedAt >= groundBakeRules.settle;
    const look = this.look(),
      density = pixels,
      size = groundBakeRules.tile,
      span = (d: number) => size / d,
      from = performance.now();
    let ready = true,
      madeOne = false;
    const wanted = new Set<string>();
    const pass = (box: Box, need: boolean) => {
      for (const [key, tile] of this.made)
        if (tile.density < pixels * groundBakeRules.keep[0] || tile.density > pixels * groundBakeRules.keep[1] || tile.look !== look) {
          this.drop(key, tile);
        }
      const d = [...this.made.values()][0]?.density ?? density,
        step = span(d),
        x0 = Math.floor(box.left / step),
        x1 = Math.floor(box.right / step),
        y0 = Math.floor(box.top / step),
        y1 = Math.floor(box.bottom / step);
      for (let ty = y0; ty <= y1; ty++)
        for (let tx = x0; tx <= x1; tx++) {
          const key = `${tx},${ty}`;
          wanted.add(key);
          let tile = this.made.get(key);
          // The part of the tile in view must have been whole when it was made.
          const seen = {
            left: Math.max(view.left, tx * step),
            right: Math.min(view.right, (tx + 1) * step),
            top: Math.max(view.top, ty * step),
            bottom: Math.min(view.bottom, (ty + 1) * step),
          };
          const covered = (t: Tile) =>
            seen.left >= seen.right || seen.top >= seen.bottom ||
            (seen.left >= t.exact.left && seen.right <= t.exact.right && seen.top >= t.exact.top && seen.bottom <= t.exact.bottom);
          if (tile && !covered(tile)) {
            this.drop(key, tile);
            tile = undefined;
          }
          if (!tile) {
            if (!settled || (madeOne && performance.now() - from >= groundBakeRules.budget)) {
              if (need) ready = false;
              continue;
            }
            madeOne = true;
            tile = this.make(tx, ty, d, step, look, exact) ?? undefined;
            if (!tile) {
              if (need) ready = false;
              continue;
            }
            this.made.set(key, tile);
            this.tiles.add(tile.picture);
            if (!covered(tile) && need) ready = false;
          }
        }
    };
    pass(view, true);
    const ahead = span(density) * groundBakeRules.ahead;
    if (ready)
      pass({ left: view.left - ahead, right: view.right + ahead, top: view.top - ahead, bottom: view.bottom + ahead }, false);
    if (this.made.size > groundBakeRules.most)
      for (const [key, tile] of this.made) if (!wanted.has(key)) this.drop(key, tile);
    this.show(ready);
  }

  private show(tiles: boolean): void {
    if (tiles === this.shown) return;
    this.shown = tiles;
    this.tiles.opacity(tiles ? 255 : 0);
    this.group.opacity(tiles ? 0 : 255);
  }

  private drop(key: string, tile: Tile): void {
    this.tiles.remove(tile.picture);
    this.made.delete(key);
  }

  /** Rasterises the bands over tile (`tx`, `ty`) at `d` texels a world pixel. */
  private make(tx: number, ty: number, d: number, step: number, look: number, exact: Box): Tile | null {
    const size = groundBakeRules.tile,
      left = tx * step,
      top = ty * step,
      // The same sums as the tiles' edges in `update`, so a tile's own edge is never a hair outside it.
      box = { left, top, right: (tx + 1) * step, bottom: (ty + 1) * step };
    if (!canvas) {
      try {
        canvas = new OffscreenCanvas(size, size);
        context = canvas.getContext('2d', { willReadFrequently: true });
      } catch {
        drawable = false;
      }
    }
    const g = context;
    if (!g) {
      drawable = false;
      return null;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, size, size);
    for (const band of this.bands) {
      const shape = band.shape;
      if (!shape.alpha || !shape.color || !shape.commands.length) continue;
      if (band.pathVersion !== shape.pathVersion) {
        band.pathVersion = shape.pathVersion;
        band.box = bandBox(band);
        band.path = undefined;
      }
      const b = band.box;
      if (!b || b.right < box.left || b.left > box.right || b.bottom < box.top || b.top > box.bottom) continue;
      const m = band.m;
      g.setTransform(m[0] * d, m[3] * d, m[1] * d, m[4] * d, (m[2] - left) * d, (m[5] - top) * d);
      const c = shape.color;
      g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${(c[3] ?? 255) / 255})`;
      g.fill(band.path ??= path(shape.commands), shape.rule === 'evenOdd' ? 'evenodd' : 'nonzero');
    }
    const data = g.getImageData(0, 0, size, size).data,
      rgba = new Uint8Array(data.buffer, data.byteOffset, data.length);
    // ThorVG takes colours weighed by their cover: only the edges need it.
    for (let i = 3; i < rgba.length; i += 4) {
      const a = rgba[i];
      if (a === 255) continue;
      rgba[i - 3] = Math.round((rgba[i - 3] * a) / 255);
      rgba[i - 2] = Math.round((rgba[i - 2] * a) / 255);
      rgba[i - 1] = Math.round((rgba[i - 1] * a) / 255);
    }
    const picture = new PictureNode(rgba, size, size, 'ABGR8888').size(step, step).translate(left, top);
    return {
      picture,
      density: d,
      look,
      exact: {
        left: Math.max(box.left, exact.left),
        right: Math.min(box.right, exact.right),
        top: Math.max(box.top, exact.top),
        bottom: Math.min(box.bottom, exact.bottom),
      },
    };
  }
}

const hasMoving = (scene: SceneNode, moving: ReadonlySet<object>): boolean =>
  scene.children.some((c) => moving.has(c) || (c instanceof SceneNode && hasMoving(c, moving)));
/** The world box of a band's outline as it stands now (the culling may have shortened it). */
function bandBox(band: Band): Box | null {
  const m = band.m;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const at = (x: number, y: number) => {
    const px = m[0] * x + m[1] * y + m[2],
      py = m[3] * x + m[4] * y + m[5];
    if (px < left) left = px;
    if (px > right) right = px;
    if (py < top) top = py;
    if (py > bottom) bottom = py;
  };
  for (const c of band.shape.commands)
    if (c[0] === 'M' || c[0] === 'L') at(c[1], c[2]);
    else if (c[0] === 'C') {
      at(c[1], c[2]);
      at(c[3], c[4]);
      at(c[5], c[6]);
    } else if (c[0] === 'R') {
      at(c[1], c[2]);
      at(c[1] + c[3], c[2] + c[4]);
    } else if (c[0] === 'E') {
      at(c[1] - c[3], c[2] - c[4]);
      at(c[1] + c[3], c[2] + c[4]);
    }
  return Number.isFinite(left + right + top + bottom) ? { left, top, right, bottom } : null;
}
function path(commands: readonly Command[]): Path2D {
  const p = new Path2D();
  for (const c of commands)
    switch (c[0]) {
      case 'M': p.moveTo(c[1], c[2]); break;
      case 'L': p.lineTo(c[1], c[2]); break;
      case 'C': p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]); break;
      case 'Z': p.closePath(); break;
      case 'R':
        if (c[5] || c[6]) p.roundRect(c[1], c[2], c[3], c[4], [Math.min(c[5], c[6])]);
        else p.rect(c[1], c[2], c[3], c[4]);
        break;
      case 'E':
        p.moveTo(c[1] + c[3], c[2]);
        p.ellipse(c[1], c[2], c[3], c[4], 0, 0, Math.PI * 2);
        p.closePath();
        break;
    }
  return p;
}
