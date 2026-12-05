// Cloud shadow silhouettes under study (the user, 2026-12-05: "The clouds feel too round"): today's puffs and three
// alternatives, chosen by `cloudRules.shape` or `?clouds=`. Every shape is soft pictures moved by transforms only.
import { PictureNode, SceneNode, type Matrix } from './paint';
import { WrappedNoise } from './cloud-mottle';
import { clamp, hash01 } from '../../engine/src/numeric';

export type CloudShape = 'veil' | 'puffs' | 'a' | 'b' | 'c' | 'none';
const shapes: readonly CloudShape[] = ['veil', 'puffs', 'a', 'b', 'c', 'none'];
const param = (name: string): string | null => {
  try {
    return new URLSearchParams(globalThis.location?.search ?? '').get(name);
  } catch {
    return null;
  }
};
const query = param('clouds'), layers = param('cloudLayers');
/** `layers` is for the study only: 'objects' hides the Cloudy mottle, 'mottle' hides the cloud objects. */
export const cloudRules: { shape: CloudShape; layers: 'all' | 'objects' | 'mottle' } = {
  shape: shapes.includes(query as CloudShape) ? (query as CloudShape) : 'veil',
  layers: layers === 'objects' || layers === 'mottle' ? layers : 'all',
};

const turn = 6.2831853;
/** The local angle of the wind in a cloud's holder, whose y is halved on screen: screen (17, 6) is local (17, 12). */
export const windAngle = Math.atan2(12, 17);

/** One soft piece of a cloud: a stamp placed, turned and stretched, swaying and swelling slowly. */
export interface Lobe {
  shape: PictureNode;
  x: number;
  y: number;
  /** Half length and half width in the holder's space. */
  rx: number;
  ry: number;
  angle: number;
  sway: number;
  rate: [number, number, number];
  phase: [number, number, number];
  /** A mass that fades in and out against its twin, so its bites and holes slowly change: turns a second and start. */
  fade?: [number, number];
}

function stampPixels(size: number, alphaAt: (u: number, v: number) => number): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const a = alphaAt(2 * (x + 0.5) / size - 1, 2 * (y + 0.5) / size - 1), pos = (y * size + x) * 4;
      pixels[pos] = Math.round(8 * a);
      pixels[pos + 1] = Math.round(14 * a);
      pixels[pos + 2] = Math.round(24 * a);
      pixels[pos + 3] = Math.round(255 * a);
    }
  return pixels;
}
const smoothstep = (a: number, b: number, t: number): number => {
  const u = clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
let wisp: PictureNode | undefined;
/** A lobe whose shade thins all the way from its middle, so stretched lobes melt into each other with no rim. */
function wispStamp(): PictureNode {
  wisp ??= new PictureNode(stampPixels(96, (u, v) => smoothstep(1, 0.25, Math.hypot(u, v))), 96, 96).size(2, 2);
  return wisp.duplicate();
}

/** Plain value noise on a lattice of `cells`, smooth between its points. */
function valueNoise(seed: number, x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy,
    sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy),
    a = hash01(seed, ix, iy), b = hash01(seed, ix + 1, iy), c = hash01(seed, ix, iy + 1), d = hash01(seed, ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function lobeTransform(l: Lobe, seconds: number): { m: Matrix; x: number; y: number; reach: number } {
  const swell = 1 + 0.07 * Math.sin(seconds * l.rate[2] + l.phase[2]),
    px = l.x + l.sway * Math.sin(seconds * l.rate[0] + l.phase[0]),
    py = l.y + l.sway * Math.sin(seconds * l.rate[1] + l.phase[1]),
    rx = l.rx * swell, ry = l.ry * swell, c = Math.cos(l.angle), s = Math.sin(l.angle),
    a = rx * c, b = -ry * s, cc = rx * s, d = ry * c;
  return { m: [a, b, px - a - b, cc, d, py - cc - d, 0, 0, 1], x: px, y: py, reach: Math.max(rx, ry) };
}

function lobeOf(shape: PictureNode, seed: number, n: number, x: number, y: number, rx: number, ry: number, angle: number, sway: number): Lobe {
  const roll = (salt: number) => hash01(43, seed, n, salt),
    pace = (salt: number) => turn / (16 + 18 * roll(salt));
  return { shape, x, y, rx, ry, angle, sway, rate: [pace(2), pace(3), pace(4)], phase: [roll(5) * turn, roll(6) * turn, roll(7) * turn] };
}

/** A's banks: each one baked picture on a grid of its own, spaced so that no two banks ever touch. */
export const bankRules = {
  /** World size of a bank's cell; a bank stays inside its cell however it wanders. */
  tile: { w: 760, h: 300 },
  cols: 5,
  rows: 6,
  /** The bank's half length and half thickness in the holder's space (y doubled), at most. */
  length: 280,
  thick: 95,
  /** How far a bank strays from the wind's line on screen. */
  wander: { x: 18, y: 8 },
  /** Its shade, one flat darkness inside the soft edge. */
  opacity: 150,
  /** Share of the cells a bank stands in when clear and when cloudy. */
  clear: 0.35,
  cloudy: 0.92,
};

/** A long bank baked once: one silhouette along x, tapering to ragged ends, lumpy on its lee side, a few bites. */
function bankPixels(seed: number, phase: number, w: number, h: number, length: number): Uint8Array {
  const pixels = new Uint8Array(w * h * 4), lean = 0.25 * (hash01(52, seed, 1) - 0.5);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = 2 * (x + 0.5) / w - 1, v = 2 * (y + 0.5) / h - 1, n = (salt: number, fx: number, fy: number) =>
        valueNoise(seed * 13 + phase + salt, (u + 1) * fx, (v + 1) * fy);
      // The spine wanders a little and the body thins to both ends, each end at its own length.
      const end = u < 0 ? 0.82 + 0.16 * hash01(52, seed, 2) : 0.8 + 0.18 * hash01(52, seed, 3),
        along = Math.min(1, Math.abs(u) / end), spine = lean * u + 0.18 * (n(1, 2.2, 1) - 0.5),
        body = Math.pow(Math.max(0, 1 - along * along), 0.55) * (0.62 + 0.5 * n(2, 3.5 * length / 280, 1.5)),
        side = v - spine, lee = side > 0 ? 0.25 * n(3, 6, 2) : 0,
        bite = smoothstep(0.66, 0.82, n(4, 7, 3)) * 0.35,
        field = body + lee - Math.abs(side) - bite + 0.12 * (n(5, 11, 4) - 0.5),
        a = smoothstep(0, 0.22, field), pos = (y * w + x) * 4;
      pixels[pos] = Math.round(8 * a);
      pixels[pos + 1] = Math.round(14 * a);
      pixels[pos + 2] = Math.round(24 * a);
      pixels[pos + 3] = Math.round(255 * a);
    }
  return pixels;
}

/** A: one long bank combed by the wind: a baked silhouette over a second phase of itself that fades in and out. */
export function bankLobes(shadow: SceneNode, seed: number): Lobe[] {
  const lobes: Lobe[] = [], roll = (salt: number) => hash01(51, seed, salt),
    length = bankRules.length * (0.62 + 0.38 * roll(1)), thick = bankRules.thick * (0.7 + 0.3 * roll(2));
  for (let k = 0; k < 2; ++k) {
    const shape = new PictureNode(bankPixels(seed, k * 97, 192, 48, length), 192, 48).size(2, 2).opacity(0);
    shadow.add(shape);
    const lobe = lobeOf(shape, seed, k, 0, 0, length, thick, windAngle, 0);
    lobe.rate[2] = 0;
    lobe.phase[2] = 0;
    // Inside both phases are whole, so the fading one changes only the edge and the darkness stays flat.
    if (k) lobe.fade = [turn / (40 + 20 * roll(3)), roll(4) * turn];
    lobes.push(lobe);
  }
  return lobes;
}

/** A broken cumulus mass baked once: joined uneven lobes with bites and holes of light, in the holder's space. */
function cumulusPixels(seed: number, phase: number, w: number, h: number): Uint8Array {
  const lobes: [number, number, number][] = [], count = 5 + Math.trunc(hash01(61, seed, 0) * 3);
  for (let i = 0; i < count; ++i) {
    const a = hash01(61, seed, i, 1) * turn, d = i ? 0.18 + 0.2 * hash01(61, seed, i, 2) : 0;
    lobes.push([Math.cos(a) * d * 1.2, Math.sin(a) * d, 0.2 + 0.14 * hash01(61, seed, i, 3)]);
  }
  return stampPixels(w, (u, v) => {
    const x = u * 0.62, y = v * 0.62 * (w / h) * (h / w);
    let body = 0;
    for (const [lx, ly, r] of lobes) body = Math.max(body, 1 - Math.hypot((x - lx) / 1.25, y - ly) / r);
    // Edges are bitten by coarse noise and the inside opened by a few holes; the phase moves both over time.
    const edge = valueNoise(seed * 7 + phase, u * 3.2 + 11, v * 3.2 + 5) + 0.5 * valueNoise(seed * 7 + phase + 3, u * 7, v * 7),
      hole = valueNoise(seed * 7 + phase + 9, u * 4.5 + 2, v * 4.5 + 8),
      field = body + (edge / 1.5 - 0.5) * 0.55 - smoothstep(0.62, 0.8, hole) * 0.45;
    return smoothstep(0, 0.36, field);
  });
}

/** B: torn cumulus, a baked mass in two phases that fade into each other, with scraps trailing downwind. */
export function cumulusLobes(shadow: SceneNode, seed: number): Lobe[] {
  const lobes: Lobe[] = [], size = 112, c = Math.cos(windAngle), s = Math.sin(windAngle),
    reach = 230 + 70 * hash01(61, seed, 9), tilt = windAngle + 0.4 * (hash01(61, seed, 10) - 0.5);
  for (let k = 0; k < 2; ++k) {
    const shape = new PictureNode(cumulusPixels(seed, k * 101, size, size), size, size).size(2, 2).opacity(0);
    shadow.add(shape);
    const lobe = lobeOf(shape, seed, k, 0, 0, reach, reach, tilt, 6);
    lobe.fade = [turn / (38 + 20 * hash01(61, seed, 11)), k * Math.PI + hash01(61, seed, 12) * turn];
    lobes.push(lobe);
  }
  const scraps = 3 + Math.trunc(hash01(61, seed, 13) * 3);
  for (let i = 0; i < scraps; ++i) {
    const roll = (salt: number) => hash01(62, seed, i, salt),
      along = reach * (0.55 + 0.35 * roll(1)) + i * 26, across = (roll(2) - 0.5) * reach * 0.9,
      r = 16 + 22 * roll(3), shape = wispStamp().opacity(0);
    shadow.add(shape);
    lobes.push(lobeOf(shape, seed, lobes.length, c * along - s * across, s * along + c * across, r * (1.8 + roll(4)), r, windAngle, r * 0.5));
  }
  return lobes;
}

/** C: a soft drifting mottle of light and shade over the whole land, no cloud objects; sparse when clear. */
export class CloudField {
  static readonly tileWidth = 2600;
  static readonly tileHeight = 1300;
  private scene = new SceneNode();
  private sparse: PictureNode[] = [];
  private dense: PictureNode[] = [];
  constructor() {
    const w = 320, h = 160, octaves = [new WrappedNoise(4, w, 71), new WrappedNoise(9, w, 72)], weights = [1, 0.45],
      sum = new Float32Array(w), thin = new Uint8Array(w * h * 4), thick = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      sum.fill(0);
      for (let i = 0; i < 2; i++) octaves[i].addRow(y / (h - 1), weights[i], sum);
      for (let x = 0; x < w; x++) {
        const n = sum[x] / 1.45, pos = (y * w + x) * 4;
        for (const [pixels, low] of [[thin, 0.5], [thick, 0.3]] as const) {
          const a = smoothstep(low, low + 0.22, n);
          pixels[pos] = Math.round(8 * a);
          pixels[pos + 1] = Math.round(14 * a);
          pixels[pos + 2] = Math.round(24 * a);
          pixels[pos + 3] = Math.round(255 * a);
        }
      }
    }
    const sparse = new PictureNode(thin, w, h).size(CloudField.tileWidth, CloudField.tileHeight),
      dense = new PictureNode(thick, w, h).size(CloudField.tileWidth, CloudField.tileHeight);
    const sparseLayer = new SceneNode(), denseLayer = new SceneNode();
    for (let i = 0; i < 4; ++i) {
      this.sparse.push(i ? sparse.duplicate() : sparse);
      this.dense.push(i ? dense.duplicate() : dense);
      sparseLayer.add(this.sparse[i]);
      denseLayer.add(this.dense[i]);
    }
    this.scene.add(sparseLayer).add(denseLayer);
  }
  layer(): SceneNode {
    return this.scene;
  }
  /** `cloudy` 0..1 fades the dense field over the sparse one; the view is in world units. */
  update(shade: number, cloudy: number, left: number, top: number, width: number, height: number, driftX: number, driftY: number): void {
    const [sparseLayer, denseLayer] = this.scene.children as SceneNode[];
    sparseLayer.opacity(Math.round(255 * clamp(1 - cloudy, 0, 1)));
    denseLayer.opacity(Math.round(255 * clamp(cloudy, 0, 1)));
    this.scene.opacity(Math.round(clamp(shade, 0, 1) * 215));
    const { tileWidth: tw, tileHeight: th } = CloudField,
      x0 = Math.floor((left - driftX) / tw) * tw + driftX, y0 = Math.floor((top - driftY) / th) * th + driftY;
    for (let i = 0; i < 4; ++i) {
      const x = x0 + (i % 2) * tw, y = y0 + Math.trunc(i / 2) * th, reaches = x < left + width && y < top + height;
      for (const tile of [this.sparse[i], this.dense[i]]) {
        if ((tile.alpha !== 0) !== reaches) tile.opacity(reaches ? 255 : 0);
        if (reaches) tile.transform([1, 0, x, 0, 1, y, 0, 0, 1]);
      }
    }
  }
}
