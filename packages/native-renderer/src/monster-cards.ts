// A monster of a horde seen from afar is drawn as a picture of its posed art: one quad, where its dozen outlines
// would be prepared again by ThorVG every time the figure moved (all of them, every frame, in a fight). The art is
// the skin itself, rasterised in its pose, and kept for every creature whose art and pose are the same: a pack in
// step shares its poses (`PoseBank`), so a horde of one kind needs a few hundred pictures, not one a frame.
import { PictureNode, SceneNode, ShapeNode, type Matrix, type PaintNode, type Shade } from './paint';
import { toned } from './webcanvas-adapter';

export const cardRules = {
  /** Texels a unit of the art, by the screen pixels a unit is drawn at: the first that is at least as many. Past the
   * last, the monster is drawn as outlines. */
  densities: [4, 8] as const,
  /** Pictures made in a frame at most; whoever finds none waiting is drawn as outlines for that frame. */
  perFrame: 24,
  /** Bytes of pictures kept; past it the oldest are let go (they are made again when wanted). */
  mostBytes: 64 * 1024 * 1024,
};

interface Card {
  picture: PictureNode;
  bytes: number;
}
/** Keep the skin's existing signature as the key: its serialized outlines can be several thousand characters. */
const cards = new Map<number, Map<string, Map<Shade | undefined, Map<readonly Matrix[], Card>>>>();
const discardOldest = new Map<Card, () => void>();
let keptBytes = 0;
/** Pictures made and shown since the page began: for the studies and the budget test. */
export const cardCounts = { made: 0, shown: 0 };
let madeIn = -1,
  madeNow = 0;
/** The frame being drawn, for the budget of pictures made. */
let frame = 0;
export function nextCardFrame(): void {
  ++frame;
}

/** Whether a card of this art in this pose (and tint) is kept, or can be made this frame. */
function cardOf(art: string, density: number, shade: Shade | undefined, pose: readonly Matrix[], skin: SceneNode, prepare: () => void): Card | null {
  let byArt = cards.get(density), byShade = byArt?.get(art), byPose = byShade?.get(shade);
  const kept = byPose?.get(pose);
  if (kept) return kept;
  if (madeIn !== frame) {
    madeIn = frame;
    madeNow = 0;
  }
  if (madeNow >= cardRules.perFrame || !drawable) return null;
  ++madeNow;
  let picture: PictureNode | null = null;
  try {
    prepare();
    picture = rasterUnitArt(skin, shade, density);
  } catch {
    // A page without a drawing canvas (a test, an old browser) draws the outlines.
    drawable = false;
  }
  if (!picture) return null;
  const card = { picture, bytes: picture.data.length };
  ++cardCounts.made;
  if (!byArt) cards.set(density, (byArt = new Map()));
  if (!byShade) byArt.set(art, (byShade = new Map()));
  if (!byPose) byShade.set(shade, (byPose = new Map()));
  byPose.set(pose, card);
  discardOldest.set(card, () => {
    byPose.delete(pose);
    if (!byPose.size) byShade.delete(shade);
    if (!byShade.size) byArt.delete(art);
    if (!byArt.size) cards.delete(density);
  });
  keptBytes += card.bytes;
  while (keptBytes > cardRules.mostBytes) {
    const [oldest, discard] = discardOldest.entries().next().value!;
    discard();
    discardOldest.delete(oldest);
    keptBytes -= oldest.bytes;
  }
  return card;
}

interface ContactShadow {
  root: SceneNode;
  vector: ShapeNode;
  rx: number;
  ry: number;
  alpha: number;
  density: number;
  picture?: PictureNode;
  /** Its picture's own matrix before a lift, and the lift now: down by `dy` in the sprite's units, scaled by `k`. */
  base?: number[];
  dy?: number;
  k?: number;
  alphaK?: number;
}
const groundShadows = new WeakMap<SceneNode, ContactShadow>();
const shadowImages = new Map<string, PictureNode>();
/** A moving creature's contact oval is the same across every pose and every creature of its kind. */
export function registerMonsterShadow(root: SceneNode, body: SceneNode, vector: PaintNode): void {
  if (!(vector instanceof ShapeNode) || !vector.color || vector.color[0] || vector.color[1] || vector.color[2]) return;
  const oval = vector.commands[0];
  if (vector.commands.length !== 1 || oval[0] !== 'E' || oval[1] || oval[2]) return;
  groundShadows.set(body, { root, vector, rx: oval[3], ry: oval[4], alpha: vector.color[3], density: 0 });
}
function groundShadowImage(shadow: ContactShadow, density: number): PictureNode | undefined {
  const { rx, ry, alpha } = shadow, key = `${rx}:${ry}:${alpha}:${density}`;
  let image = shadowImages.get(key);
  if (image) return image;
  const x = Math.ceil(rx * density) + 1, y = Math.ceil(ry * density) + 1;
  const canvas = new OffscreenCanvas(x * 2, y * 2);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return;
  g.fillStyle = `rgba(0,0,0,${alpha / 255})`;
  g.beginPath();
  g.ellipse(x, y, rx * density, ry * density, 0, 0, Math.PI * 2);
  g.fill();
  // The oval is black, so its RGB bytes are already premultiplied.
  const pixels = g.getImageData(0, 0, x * 2, y * 2).data;
  image = new PictureNode(new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength), x * 2, y * 2)
    .size(x * 2 / density, y * 2 / density).translate(-x / density, -y / density);
  shadowImages.set(key, image);
  return image;
}
/** Swap only on a detail/density change; recoil and wind-up move the body independently above this oval. */
function showGroundShadow(shadow: ContactShadow, density: number): void {
  if (shadow.density !== density) {
    const before = shadow.picture ?? shadow.vector;
    const picture = density ? groundShadowImage(shadow, density)?.duplicate() : undefined;
    shadow.root.children = shadow.root.children.map(child => child === before ? picture ?? shadow.vector : child);
    shadow.picture = picture;
    shadow.density = density;
    shadow.base = undefined;
  }
  // A flung monster leaves its contact shadow behind.
  if (shadow.picture && shadow.picture.alpha !== shadow.vector.alpha) shadow.picture.opacity(shadow.vector.alpha);
  placeLift(shadow);
}
/** Keeps a leaping monster's oval on the ground: `air` screen px up, `scaleY` the sprite's vertical scale. */
export function liftMonsterShadow(body: SceneNode, air: number, scaleY: number, height: number): void {
  const shadow = groundShadows.get(body);
  if (!shadow) return;
  const h = Math.min(1, Math.max(0, air) / Math.max(1, height * 0.6));
  shadow.dy = air > 0 ? air / (scaleY || 1) : 0;
  shadow.k = 1 - 0.4 * h;
  shadow.alphaK = h < 0.25 ? 1 : h < 0.6 ? 0.8 : 0.62;
  placeLift(shadow);
}
function placeLift(shadow: ContactShadow): void {
  const dy = shadow.dy ?? 0, k = shadow.k ?? 1, v = shadow.vector;
  v.transform([k, 0, 0, 0, k, dy, 0, 0, 1]);
  // A flung body hid its oval (0): leave that alone.
  if (v.alpha) v.opacity(Math.round(255 * (shadow.alphaK ?? 1)));
  const p = shadow.picture;
  if (p) {
    const b = (shadow.base ??= [...p.matrix]);
    p.transform([k * b[0], 0, k * b[2], 0, k * b[4], k * b[5] + dy, 0, 0, 1]);
    if (p.alpha) p.opacity(v.alpha);
  }
}

interface Shown {
  holder: PictureNode;
  card: Card;
}
const shown = new WeakMap<SceneNode, Shown>();
/** Detached instances of an immutable pose already uploaded to ThorVG. A paint can only be attached to one body. */
const spare = new Map<Card, PictureNode[]>();
let spareBytes = 0;
/** Keep uploaded copies across the world's native resource sweep while another creature can use them. */
export function* spareMonsterPictures(): Iterable<PictureNode> {
  for (const copies of spare.values()) yield* copies;
}
function takePicture(card: Card): PictureNode {
  const copies = spare.get(card);
  if (!copies?.length) return card.picture.duplicate();
  const picture = copies.pop()!;
  spareBytes -= card.bytes;
  if (!copies.length) spare.delete(card);
  return picture;
}
function returnPicture(card: Card, picture: PictureNode): void {
  // This copy has just left its only body. A pooled picture must not keep the departed monster alive.
  picture.holders = undefined;
  let copies = spare.get(card);
  if (copies && copies.length >= 4) return;
  while (spareBytes + card.bytes > 8 * 1024 * 1024 && spare.size) {
    const [oldest, held] = spare.entries().next().value!;
    spare.delete(oldest);
    spareBytes -= oldest.bytes * held.length;
    if (oldest === card) copies = undefined;
  }
  if (!copies) spare.set(card, (copies = []));
  copies.push(picture);
  spareBytes += card.bytes;
}
/** The texels a unit a card is made at for art drawn `pixels` screen pixels a unit, or 0 for none. */
export const cardDensity = (pixels: number): number => cardRules.densities.find((d) => pixels <= d) ?? 0;
/**
 * Shows `skin` (posed in `pose`, under `body`) as its card made at `density` texels a unit, or as its outlines when
 * that is 0 or no card can be had. `signature` is the skin's art (`RigSkin.signature`); the body's own tint is baked
 * into the card.
 */
export function showMonsterCard(body: SceneNode, skin: SceneNode, signature: string | null, pose: readonly Matrix[] | null, density: number, prepare: () => void): boolean {
  let state = shown.get(body);
  const card = density && signature && pose ? cardOf(signature, density, body.shade, pose, skin, prepare) : null;
  const shadow = groundShadows.get(body);
  if (shadow) showGroundShadow(shadow, card && !shadow.root.shade ? density : 0);
  if (!card) {
    prepare();
    if (state?.holder.alpha) state.holder.opacity(0);
    if (!skin.alpha) skin.opacity(255);
    return false;
  }
  if (!state) {
    const holder = takePicture(card);
    shown.set(body, (state = { holder, card }));
    body.add(holder);
  } else if (state.card !== card) {
    const holder = takePicture(card), previous = state.holder;
    body.children = body.children.map(child => child === previous ? holder : child);
    returnPicture(state.card, previous);
    state.holder = holder;
    state.card = card;
  }
  if (state.holder.alpha !== 255) state.holder.opacity(255);
  ++cardCounts.shown;
  if (skin.alpha) skin.opacity(0);
  return true;
}

/**
 * Whether the card `body` shows covers any of `region` (canvas pixels) where it is drawn over `drawn` (the canvas box
 * of its picture): a monster is picked by its silhouette, never by its picture's box. Undefined while no card shows.
 */
export function cardCovers(
  body: SceneNode,
  region: { x: number; y: number; w: number; h: number },
  drawnBox: (node: PictureNode) => { x: number; y: number; w: number; h: number } | null,
): boolean | undefined {
  const state = shown.get(body);
  if (!state?.holder.alpha) return undefined;
  const holder = body.holders?.find((h) => h instanceof SceneNode && h.children.includes(body)),
    // Turned to face left, the picture is drawn mirrored in its box.
    mirrored = (holder ? Math.sign(holder.matrix[0]) : 1) * Math.sign(body.matrix[0] || 1) < 0;
  return pictureCovers(state.holder, region, drawnBox(state.holder), mirrored);
}

type PixelBox = { x: number; y: number; w: number; h: number };
/** Test the visible texels of a monster or tree child in its actual prepared canvas bounds. */
export function pictureCovers(picture: PictureNode, region: PixelBox, drawn: PixelBox | null, mirrored: boolean): boolean {
  if (!drawn || drawn.w <= 0 || drawn.h <= 0) return false;
  const { data, width, height } = picture;
  const left = Math.max(region.x, drawn.x),
    top = Math.max(region.y, drawn.y),
    right = Math.min(region.x + region.w, drawn.x + drawn.w),
    bottom = Math.min(region.y + region.h, drawn.y + drawn.h);
  if (right <= left || bottom <= top) return false;
  // The texels under the region, one a canvas pixel (a pick is one pixel; a marquee a few hundred).
  for (let y = top; y < bottom; y = Math.floor(y) + 1)
    for (let x = left; x < right; x = Math.floor(x) + 1) {
      const u0 = Math.floor(((x - drawn.x) / drawn.w) * width),
        u = mirrored ? width - 1 - u0 : u0,
        v = Math.floor(((y - drawn.y) / drawn.h) * height);
      if (u >= 0 && v >= 0 && u < width && v < height && data[(v * width + u) * 4 + 3] >= 128) return true;
    }
  return false;
}

// Rasterising: the art's own outlines, fills and strokes through a 2D canvas, in the units of the body.
type Affine = [number, number, number, number, number, number];
const times = (m: Affine, n: Matrix): Affine => [
  m[0] * n[0] + m[1] * n[3],
  m[0] * n[1] + m[1] * n[4],
  m[0] * n[2] + m[1] * n[5] + m[2],
  m[3] * n[0] + m[4] * n[3],
  m[3] * n[1] + m[4] * n[4],
  m[3] * n[2] + m[4] * n[5] + m[5],
];
const unit: Affine = [1, 0, 0, 0, 1, 0];
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** Every shape that shows, with the matrix it is drawn through. */
function shapesOf(node: PaintNode, m: Affine, out: [ShapeNode, Affine][]): boolean {
  if (!node.alpha) return true;
  // A part seen through is a group ThorVG lays over the rest at once: not a card's to tell.
  if (node.alpha !== 255 || node.clipper || node.masking || node.blending !== 'normal') return false;
  const mine = times(m, node.matrix);
  if (node instanceof SceneNode) {
    if (node.shade) return false;
    for (const child of node.children) if (!shapesOf(child, mine, out)) return false;
    return true;
  }
  if (!(node instanceof ShapeNode) || node.gradient || node.rings || node.curves || node.dash) return false;
  out.push([node, mine]);
  return true;
}
function grow(box: Box, m: Affine, x: number, y: number, pad: number): void {
  const px = m[0] * x + m[1] * y + m[2],
    py = m[3] * x + m[4] * y + m[5];
  box.left = Math.min(box.left, px - pad);
  box.right = Math.max(box.right, px + pad);
  box.top = Math.min(box.top, py - pad);
  box.bottom = Math.max(box.bottom, py + pad);
}
function bounds(shapes: readonly [ShapeNode, Affine][]): Box {
  const box: Box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [shape, m] of shapes) {
    const stroked = shape.strokeColor && shape.width ? shape.width : 0,
      // The pen's reach through the matrix: its largest stretch.
      pad = (stroked / 2) * Math.max(Math.hypot(m[0], m[3]), Math.hypot(m[1], m[4]));
    for (const c of shape.commands)
      switch (c[0]) {
        case 'M':
        case 'L':
          grow(box, m, c[1], c[2], pad);
          break;
        case 'C':
          grow(box, m, c[1], c[2], pad);
          grow(box, m, c[3], c[4], pad);
          grow(box, m, c[5], c[6], pad);
          break;
        case 'R':
          grow(box, m, c[1], c[2], pad);
          grow(box, m, c[1] + c[3], c[2] + c[4], pad);
          grow(box, m, c[1], c[2] + c[4], pad);
          grow(box, m, c[1] + c[3], c[2], pad);
          break;
        case 'E':
          grow(box, m, c[1] - c[3], c[2] - c[4], pad);
          grow(box, m, c[1] + c[3], c[2] + c[4], pad);
          grow(box, m, c[1] - c[3], c[2] + c[4], pad);
          grow(box, m, c[1] + c[3], c[2] - c[4], pad);
          break;
      }
  }
  return box;
}
let canvas: OffscreenCanvas | null = null;
/** False once a canvas to draw on cannot be had: every monster is then drawn as outlines without asking again. */
let drawable = true;
let context: OffscreenCanvasRenderingContext2D | null = null;
const css = (c: readonly number[]) => `rgba(${c[0]},${c[1]},${c[2]},${c[3] / 255})`;
/** Draw in local coordinates when the caller will continue to animate the mount's own transform. */
export function rasterUnitArt(skin: SceneNode, shade: Shade | undefined, d: number, placement = skin.matrix): PictureNode | null {
  if (!drawable) return null;
  try {
    return raster(skin, shade, d, placement);
  } catch {
    // A context without the offscreen drawing APIs can still show the vector art.
    drawable = false;
    return null;
  }
}
function raster(skin: SceneNode, shade: Shade | undefined, d: number, placement: Matrix): PictureNode | null {
  const shapes: [ShapeNode, Affine][] = [],
    // The skin's own place under the body is part of the picture; the skin itself is switched off while it shows.
    m = times(unit, placement);
  for (const child of skin.children) if (!shapesOf(child, m, shapes)) return null;
  if (typeof OffscreenCanvas === 'undefined') drawable = false;
  if (!shapes.length || !drawable) return null;
  const box = bounds(shapes);
  if (!Number.isFinite(box.left + box.right + box.top + box.bottom)) return null;
  const x0 = Math.floor(box.left * d) - 1,
    y0 = Math.floor(box.top * d) - 1,
    w = Math.ceil(box.right * d) + 1 - x0,
    h = Math.ceil(box.bottom * d) + 1 - y0;
  if (w <= 0 || h <= 0 || w * h > 512 * 512) return null;
  if (!canvas || canvas.width < w || canvas.height < h) {
    canvas = new OffscreenCanvas(Math.max(w, canvas?.width ?? 0), Math.max(h, canvas?.height ?? 0));
    context = canvas.getContext?.('2d', { willReadFrequently: true }) ?? null;
  }
  const g = context;
  if (!g) {
    drawable = false;
    return null;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  for (const [shape, m] of shapes) {
    g.setTransform(m[0] * d, m[3] * d, m[1] * d, m[4] * d, m[2] * d - x0, m[5] * d - y0);
    const path = new Path2D();
    for (const c of shape.commands)
      switch (c[0]) {
        case 'M':
          path.moveTo(c[1], c[2]);
          break;
        case 'L':
          path.lineTo(c[1], c[2]);
          break;
        case 'C':
          path.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
          break;
        case 'Z':
          path.closePath();
          break;
        case 'R':
          if (c[5] || c[6]) path.roundRect(c[1], c[2], c[3], c[4], [Math.min(c[5], c[6])]);
          else path.rect(c[1], c[2], c[3], c[4]);
          break;
        case 'E':
          path.moveTo(c[1] + c[3], c[2]);
          path.ellipse(c[1], c[2], c[3], c[4], 0, 0, Math.PI * 2);
          path.closePath();
          break;
      }
    if (shape.color) {
      g.fillStyle = css(toned(shape.color, shade));
      g.fill(path, shape.rule === 'evenOdd' ? 'evenodd' : 'nonzero');
    }
    if (shape.strokeColor && shape.width) {
      g.lineWidth = shape.width;
      g.lineCap = shape.cap ?? 'butt';
      g.lineJoin = shape.join ?? 'miter';
      g.strokeStyle = css(toned(shape.strokeColor, shade));
      g.stroke(path);
    }
  }
  const pixels = g.getImageData(0, 0, w, h).data;
  // The canvas already returns straight RGBA. ThorVG accepts its bytes directly.
  return new PictureNode(new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength), w, h, 'ABGR8888S')
    .size(w / d, h / d).translate(x0 / d, y0 / d);
}
