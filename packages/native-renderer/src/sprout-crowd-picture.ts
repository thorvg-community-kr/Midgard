// A distant marching or resting child occupies at most 36 screen pixels. Store its
// actual painted rings at four texels per world unit. ThorVG draws the finished card.
import { PictureNode, SceneNode, type Rgb } from './paint';
import type { Rings } from './outline-rings';

export interface CrowdInk {
  rings: Rings;
  ink: Rgb;
}
interface Frame {
  key: string;
  inks: readonly CrowdInk[];
}
const density = 4;
const subpixels = 2;
const grid = density * subpixels;
const frames = new WeakMap<SceneNode, Frame>();
const pixels = new WeakMap<readonly CrowdInk[], PictureNode>();
export function crowdFrame(paint: SceneNode, key: string, inks: readonly CrowdInk[]): void {
  frames.set(paint, { key, inks });
}
export function clearCrowdFrame(paint: SceneNode): void {
  frames.delete(paint);
}
export const hasCrowdFrame = (paint: SceneNode): boolean => frames.has(paint);

function raster(inks: readonly CrowdInk[]): PictureNode {
  const saved = pixels.get(inks);
  if (saved) return saved;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { rings } of inks) for (let i = 0; i < rings.used; i += 2) {
    const x = rings.points[i], y = rings.points[i + 1];
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const x0 = Math.floor(left * density) - 1, y0 = Math.floor(top * density) - 1;
  const w = Math.ceil(right * density) + 1 - x0, h = Math.ceil(bottom * density) + 1 - y0;
  const width = w * subpixels, height = h * subpixels, samples = new Uint32Array(width * height);
  // A row can cross several disconnected rings, including the eye window in the face.
  // Accumulating signed crossings gives exactly the nonzero rule of the native shape.
  for (const { ink, rings } of inks) {
    const rows: number[][] = [];
    let offset = 0;
    for (let n = 0; n < rings.count; n++) {
      const end = offset + rings.sizes[n] * 2;
      let last = end - 2;
      for (let i = offset; i < end; last = i, i += 2) {
        const ax = rings.points[last] * grid - x0 * subpixels, ay = rings.points[last + 1] * grid - y0 * subpixels;
        const bx = rings.points[i] * grid - x0 * subpixels, by = rings.points[i + 1] * grid - y0 * subpixels;
        const first = Math.ceil(Math.min(ay, by) - .5), stop = Math.ceil(Math.max(ay, by) - .5);
        for (let y = first; y < stop; y++) {
          const x = Math.ceil(ax + (y + .5 - ay) * (bx - ax) / (by - ay) - .5);
          (rows[y] ??= []).push(x * 2 + Number(by > ay));
        }
      }
      offset = end;
    }
    const colour = (255 << 24) | (ink[2] << 16) | (ink[1] << 8) | ink[0];
    rows.forEach((row, y) => {
      row.sort((a, b) => a - b);
      let winding = 0, start = 0;
      for (const edge of row) {
        const x = Math.floor(edge / 2);
        if (!winding) start = x;
        winding += (edge & 1) ? 1 : -1;
        if (!winding) samples.fill(colour, y * width + start, y * width + x);
      }
    });
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * 2 * width + x * 2, at = (y * w + x) * 4;
    const a = samples[i], b = samples[i + 1], c = samples[i + width], d = samples[i + width + 1];
    for (let channel = 0; channel < 4; channel++) {
      const shift = channel * 8;
      rgba[at + channel] = Math.round((((a >>> shift) & 255) + ((b >>> shift) & 255) + ((c >>> shift) & 255) + ((d >>> shift) & 255)) / 4);
    }
  }
  const image = new PictureNode(rgba, w, h, 'ABGR8888').size(w / density, h / density).translate(x0 / density, y0 / density);
  pixels.set(inks, image);
  return image;
}

class CrowdCards extends SceneNode {
  private held = new Map<string, PictureNode>();
  private current?: PictureNode;
  private key = '';
  show(frame: Frame): void {
    if (this.key === frame.key) return;
    this.key = frame.key;
    this.current?.opacity(0);
    let picture = this.held.get(frame.key);
    if (!picture) {
      picture = raster(frame.inks).duplicate();
      this.held.set(frame.key, picture);
      this.add(picture);
      // Enough for both half-strides and idle. A new costume makes room for itself.
      if (this.held.size > 64) {
        const first = this.held.keys().next().value!;
        this.remove(this.held.get(first)!);
        this.held.delete(first);
      }
    }
    this.current = picture.opacity(255);
  }
}
const cards = new WeakMap<SceneNode, CrowdCards>();
export function crowdCard(paint: SceneNode): SceneNode {
  let card = cards.get(paint);
  if (!card) { card = new CrowdCards(); cards.set(paint, card); }
  card.show(frames.get(paint)!);
  const a = card.matrix, b = paint.matrix;
  if (a[0] !== b[0] || a[2] !== b[2] || a[4] !== b[4] || a[5] !== b[5]) card.transform(b);
  return card;
}
