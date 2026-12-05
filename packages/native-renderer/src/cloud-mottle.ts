import { f32, hash01, lround, clamp, u32 } from '../../engine/src/numeric';
import { SceneNode, PictureNode } from './paint';

const amplitudes = [1, 0.5, 0.25, 0.125];
const totalAmplitude = amplitudes.reduce((sum, value) => sum + value, 0);
const smooth = (t: number): number => f32(f32(t * t) * f32(3 - f32(2 * t)));
const blend = (a: number, b: number, t: number): number => f32(a + f32(f32(b - a) * t));

export class WrappedNoise {
  private readonly values: Float32Array;
  private top: Float32Array;
  private bottom: Float32Array;
  private topCell = -2;

  constructor(private readonly period: number, private readonly width: number, seed: number) {
    this.values = new Float32Array(period * period);
    for (let y = 0; y < period; y++)
      for (let x = 0; x < period; x++) this.values[y * period + x] = hash01(seed, x, y);
    this.top = new Float32Array(width);
    this.bottom = new Float32Array(width);
  }

  /** Sample a lattice row horizontally once for every pixel row that shares it. */
  private horizontal(cell: number, out: Float32Array): void {
    const { values, period, width } = this, row = cell * period;
    for (let x = 0; x < width; x++) {
      const u = f32(f32(x / f32(width - 1)) * period), left = Math.floor(u);
      out[x] = blend(values[row + left % period], values[row + (left + 1) % period], smooth(f32(u - left)));
    }
  }

  addRow(v: number, amplitude: number, sum: Float32Array): void {
    const y = f32(v * this.period), lower = Math.floor(y), cell = lower % this.period;
    if (cell !== this.topCell) {
      if (cell === (this.topCell + 1) % this.period) {
        const prior = this.top;
        this.top = this.bottom;
        this.bottom = prior;
      } else this.horizontal(cell, this.top);
      this.horizontal((cell + 1) % this.period, this.bottom);
      this.topCell = cell;
    }
    const weight = smooth(f32(y - lower)), { top, bottom } = this;
    for (let x = 0; x < sum.length; x++) sum[x] = f32(sum[x] + f32(blend(top[x], bottom[x], weight) * amplitude));
  }
}

function blotchOctaves(width: number, seed: number): WrappedNoise[] {
  return amplitudes.map((_, i) => new WrappedNoise(6 << i, width, u32(seed + i)));
}
function blotchRows(pixels: Uint32Array, width: number, height: number, octaves: readonly WrappedNoise[], from: number, to: number): void {
  const sum = new Float32Array(width);
  for (let y = from; y < to; y++) {
    sum.fill(0);
    const v = f32(y / f32(height - 1));
    for (let i = 0; i < octaves.length; i++) octaves[i].addRow(v, amplitudes[i], sum);
    for (let x = 0; x < width; x++) {
      const n = f32(sum[x] / totalAmplitude);
      const t = clamp(f32(f32(n - f32(0.5)) / f32(0.18)), 0, 1),
        alpha = lround(f32(f32(f32(255 * t) * t) * f32(3 - f32(2 * t))));
      pixels[f32(f32(y * width) + x)] = ((alpha << 24) | (8 << 16) | (14 << 8) | 24) >>> 0;
    }
  }
}
export function cloudBlotches(width: number, height: number, seed: number): Uint32Array {
  const pixels = new Uint32Array(f32(width * height));
  blotchRows(pixels, width, height, blotchOctaves(width, seed), 0, height);
  return pixels;
}
let field: Uint8Array | undefined;
/** Makes the clouds' field a band of rows a step, ahead of the first game that shows it. */
export function* warmCloudField(): Generator<void, void> {
  if (field) return;
  const pixels = new Uint32Array(1024 * 512), octaves = blotchOctaves(1024, 53);
  for (let y = 0; y < 512; y += 16) {
    blotchRows(pixels, 1024, 512, octaves, y, y + 16);
    yield;
  }
  field ??= new Uint8Array(pixels.buffer);
}
export class CloudMottle {
  static readonly tileWidth = 2048;
  static readonly tileHeight = 1024;
  private scene = new SceneNode();
  private tiles: PictureNode[] = [];
  constructor() {
    field ??= new Uint8Array(cloudBlotches(1024, 512, 53).buffer);
    const first = new PictureNode(field, 1024, 512, 'ARGB8888S').size(2048, 1024);
    this.tiles.push(first);
    while (this.tiles.length < 45) this.tiles.push(first.duplicate());
    for (const tile of this.tiles) this.scene.add(tile);
  }
  layer(): SceneNode {
    return this.scene;
  }
  /** `width` and `height` are the world size of the view: a tile that does not reach it is left out of the scene. */
  update(
    strength: number,
    left: number,
    top: number,
    driftX: number,
    driftY: number,
    width = Infinity,
    height = Infinity,
    most = 120,
    skyOpacity = 255,
  ): void {
    // The tiles abut, so their shared opacity can be applied without a composited scene.
    const opacity = Math.round((Math.trunc(f32(most * clamp(strength, 0, 1))) * skyOpacity) / 255);
    this.scene.opacity(opacity > 0 ? 255 : 0);
    if (!opacity) return;
    const x0 = f32(f32(Math.floor(f32(f32(left - driftX) / 2048)) * 2048) + driftX),
      y0 = f32(f32(Math.floor(f32(f32(top - driftY) / 1024)) * 1024) + driftY);
    for (let row = 0; row < 9; row++)
      for (let col = 0; col < 5; col++) {
        const tile = this.tiles[f32(f32(row * 5) + col)],
          reaches = f32(x0 + f32(col * 2048)) < left + width && f32(y0 + f32(row * 1024)) < top + height;
        tile.opacity(reaches ? opacity : 0);
        if (!reaches) continue;
        tile.transform([
          1,
          0,
          f32(x0 + f32(col * 2048)),
          0,
          1,
          f32(y0 + f32(row * 1024)),
          0,
          0,
          1,
        ]);
      }
  }
}
