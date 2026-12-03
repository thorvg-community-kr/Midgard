// A child at the crowd cut occupies at most 36 screen pixels. Store its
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

/** New outfits and strokes can arrive together. Draw their outlines until a picture fits this frame's budget. */
export function prepareCrowdPicture(paint: SceneNode, budget: { left: number }): PictureNode | undefined {
  const frame = frames.get(paint);
  if (!frame) return;
  const saved = pixels.get(frame.inks);
  if (saved) return saved;
  if (!budget.left) return;
  budget.left--;
  return raster(frame.inks);
}

// Only the final card is retained. The scanlines and supersampled image can serve the next pose.
const rows: { edges: number[]; count: number }[] = [];
let samples = new Uint32Array();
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
  const width = w * subpixels, height = h * subpixels;
  if (samples.length < width * height) samples = new Uint32Array(width * height);
  else samples.fill(0, 0, width * height);
  // A row can cross several disconnected rings, including the eye window in the face.
  // Accumulating signed crossings gives exactly the nonzero rule of the native shape.
  for (const { ink, rings } of inks) {
    let offset = 0, firstRow = height, stopRow = 0;
    for (let n = 0; n < rings.count; n++) {
      const end = offset + rings.sizes[n] * 2;
      let last = end - 2;
      for (let i = offset; i < end; last = i, i += 2) {
        const ax = rings.points[last] * grid - x0 * subpixels, ay = rings.points[last + 1] * grid - y0 * subpixels;
        const bx = rings.points[i] * grid - x0 * subpixels, by = rings.points[i + 1] * grid - y0 * subpixels;
        const first = Math.ceil(Math.min(ay, by) - .5), stop = Math.ceil(Math.max(ay, by) - .5);
        firstRow = Math.min(firstRow, first);
        stopRow = Math.max(stopRow, stop);
        for (let y = first; y < stop; y++) {
          const x = Math.ceil(ax + (y + .5 - ay) * (bx - ax) / (by - ay) - .5);
          const row = rows[y] ??= { edges: [], count: 0 };
          row.edges[row.count++] = x * 2 + Number(by > ay);
        }
      }
      offset = end;
    }
    const colour = (255 << 24) | (ink[2] << 16) | (ink[1] << 8) | ink[0];
    for (let y = firstRow; y < stopRow; y++) {
      const row = rows[y];
      if (!row?.count) continue;
      const { edges, count } = row;
      // The usual scanline crosses just two edges. Keep the short crossing lists sorted in place.
      for (let i = 1; i < count; i++) {
        const edge = edges[i];
        let j = i;
        while (j && edges[j - 1] > edge) {
          edges[j] = edges[j - 1];
          j--;
        }
        edges[j] = edge;
      }
      let winding = 0, start = 0;
      for (let i = 0; i < count; i++) {
        const edge = edges[i];
        const x = Math.floor(edge / 2);
        if (!winding) start = x;
        winding += (edge & 1) ? 1 : -1;
        if (!winding) samples.fill(colour, y * width + start, y * width + x);
      }
      row.count = 0;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * 2 * width + x * 2, at = (y * w + x) * 4;
    const a = samples[i], b = samples[i + 1], c = samples[i + width], d = samples[i + width + 1];
    if (!(a | b | c | d)) continue;
    // Sum two channels at a time in separate 16-bit fields. Two in each field rounds the four-sample average.
    const mask = 0x00ff00ff;
    const rb = (a & mask) + (b & mask) + (c & mask) + (d & mask) + 0x00020002;
    const ga = ((a >>> 8) & mask) + ((b >>> 8) & mask) + ((c >>> 8) & mask) + ((d >>> 8) & mask) + 0x00020002;
    rgba[at] = rb >>> 2;
    rgba[at + 1] = ga >>> 2;
    rgba[at + 2] = rb >>> 18;
    rgba[at + 3] = ga >>> 18;
  }
  const image = new PictureNode(rgba, w, h, 'ABGR8888').size(w / density, h / density).translate(x0 / density, y0 / density);
  pixels.set(inks, image);
  return image;
}

class CrowdCards extends SceneNode {
  private readonly held = new WeakMap<PictureNode, PictureNode>();
  current?: PictureNode;
  private key = '';
  show(frame: Frame): void {
    if (this.key === frame.key) return;
    this.key = frame.key;
    this.current?.opacity(0);
    const source = raster(frame.inks);
    let picture = this.held.get(source);
    if (!picture) {
      picture = source.duplicate();
      this.held.set(source, picture);
    }
    this.current = picture.opacity(255);
    // Only the displayed picture needs a native paint at the next resource sweep.
    this.children = [picture];
  }
}
const cards = new WeakMap<SceneNode, CrowdCards>();
export const shownCrowdPicture = (paint: SceneNode): PictureNode | undefined => cards.get(paint)?.current;
export function crowdCard(paint: SceneNode): SceneNode {
  let card = cards.get(paint);
  if (!card) { card = new CrowdCards(); cards.set(paint, card); }
  card.show(frames.get(paint)!);
  const a = card.matrix, b = paint.matrix;
  if (a[0] !== b[0] || a[2] !== b[2] || a[4] !== b[4] || a[5] !== b[5]) card.transform(b);
  return card;
}
