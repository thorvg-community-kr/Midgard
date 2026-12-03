import type { Rings } from './outline-rings';
import type { Curves } from './outline-curves';
export type Rgb = readonly [number, number, number];
export type Rgba = readonly [number, number, number, number];
export type Matrix = readonly [number, number, number, number, number, number, number, number, number];
export type Command =
  | ['M', number, number]
  | ['L', number, number]
  | ['C', number, number, number, number, number, number]
  | ['Z']
  | ['R', number, number, number, number, number, number]
  | ['E', number, number, number, number];
export interface Gradient {
  type: 'linear' | 'radial';
  coordinates: number[];
  stops: { offset: number; color: Rgba }[];
}
export type Blend = 'normal' | 'softLight' | 'add' | 'multiply' | 'screen';
/** A tone mixed into every colour under a scene: how the mist dims what stands in it. */
export interface Shade {
  readonly tone: Rgb;
  /** 0 leaves the colours alone, 255 leaves only the tone. With a `rise`, the strength at the foot and below. */
  readonly strength: number;
  /** Laid over the scene as one picture, for what cannot be recoloured shape by shape (a Lottie building). */
  readonly whole?: boolean;
  /**
   * Mist lying on the ground: `strength` at the height `foot` (in the scene's own coordinates) and below it,
   * easing to `top` at `height` above it and higher, so a thing stands in the mist up to its knees instead of
   * changing colour whole.
   */
  readonly rise?: { readonly foot: number; readonly height: number; readonly top: number };
}
const evenShades = new WeakMap<Shade, Shade>();
/** A risen shade laid on evenly, half way between its foot and its top: for what cannot take it by height. */
export function evenShade(shade: Shade): Shade {
  if (!shade.rise) return shade;
  let even = evenShades.get(shade);
  if (!even) {
    even = { tone: shade.tone, strength: (shade.strength + shade.rise.top) / 2, whole: shade.whole };
    evenShades.set(shade, even);
  }
  return even;
}
/**
 * The shade a child with the transform `m` takes: a rise is measured in heights, so a child moved across or
 * slanted keeps it, and any other transform takes it evenly.
 */
export function shadeWithin(shade: Shade | undefined, m: Matrix): Shade | undefined {
  return shade?.rise && !(m[3] === 0 && m[4] === 1 && m[5] === 0) ? evenShade(shade) : shade;
}
export const identity: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const f = Math.fround;
/** The pass of the adapters' `sync` now under way or last begun; a change is stamped with it. */
let pass = 1;
/** Begins a pass of `sync` from the top: what changes from now on is told apart from what it sends. */
export function nextPass(): number {
  return ++pass;
}
/** Holders of a node beyond this many are pruned to those that still hold it. */
const mostHolders = 16;
export abstract class PaintNode {
  abstract readonly type: 'shape' | 'scene' | 'text' | 'picture' | 'animation' | 'svg';
  private revision = 0;
  /** The pass in which it, or anything under it, last changed; a node sent after that pass is drawn as it is. */
  changed = 0;
  /** Latest change below this node, separate from its own transform, opacity or style. */
  descendantsChanged = 0;
  /** What holds it as it was last sent (its scenes, the node it clips or masks): a change reaches them too. */
  holders?: PaintNode[];
  /** Every change to what is drawn bumps the version, which marks the node and everything holding it. */
  get version(): number {
    return this.revision;
  }
  set version(value: number) {
    this.revision = value;
    this.touch();
  }
  /** Marks it and its holders changed. A holder already marked in this pass has had its own holders marked. */
  touch(fromBelow = false): void {
    if (fromBelow) this.descendantsChanged = pass;
    if (this.changed === pass) return;
    this.changed = pass;
    const holders = this.holders;
    if (holders) for (let i = 0; i < holders.length; i++) holders[i].touch(true);
  }
  /** Records that `holder` draws this node, so that a change here reaches it. */
  heldBy(holder: PaintNode): void {
    const holders = (this.holders ??= []);
    if (holders.includes(holder)) return;
    holders.push(holder);
    if (holders.length > mostHolders)
      this.holders = holders.filter(
        (h) => (h instanceof SceneNode && h.children.includes(this)) || h.clipper === this || h.masking?.paint === this,
      );
  }
  matrix: Matrix = identity;
  private opacityValue = 255;
  get alpha(): number {
    return this.opacityValue;
  }
  set alpha(value: number) {
    const previous = this.opacityValue;
    if (previous === value) return;
    this.opacityValue = value;
    if ((previous === 0) !== (value === 0) && this.holders)
      for (const holder of this.holders) if (holder instanceof SceneNode) holder.childrenRevision++;
    this.version++;
  }
  blending: Blend = 'normal';
  clipper?: PaintNode;
  masking?: { paint: PaintNode; method: 'alpha' | 'inverseAlpha' };
  /** A matrix the node already has changes nothing: what holds it is not marked, so nothing is sent or re-measured. */
  transform(matrix: Matrix): this {
    const m = this.matrix;
    if (
      m[0] === f(matrix[0]) && m[1] === f(matrix[1]) && m[2] === f(matrix[2]) &&
      m[3] === f(matrix[3]) && m[4] === f(matrix[4]) && m[5] === f(matrix[5]) &&
      m[6] === f(matrix[6]) && m[7] === f(matrix[7]) && m[8] === f(matrix[8])
    )
      return this;
    this.matrix = [
      f(matrix[0]),
      f(matrix[1]),
      f(matrix[2]),
      f(matrix[3]),
      f(matrix[4]),
      f(matrix[5]),
      f(matrix[6]),
      f(matrix[7]),
      f(matrix[8]),
    ];
    this.version++;
    return this;
  }
  translate(x: number, y: number): this {
    const m = this.matrix;
    return this.transform([m[0], m[1], f(x), m[3], m[4], f(y), m[6], m[7], m[8]]);
  }
  opacity(value: number): this {
    this.alpha = Math.trunc(value) & 255;
    return this;
  }
  blend(value: Blend): this {
    this.blending = value;
    this.version++;
    return this;
  }
  clip(paint: PaintNode): this {
    this.clipper = paint;
    this.version++;
    return this;
  }
  mask(paint: PaintNode, method: 'alpha' | 'inverseAlpha'): this {
    this.masking = { paint, method };
    this.version++;
    return this;
  }
}
export class ShapeNode extends PaintNode {
  readonly type = 'shape' as const;
  commands: Command[] = [];
  pathVersion = 0;
  /** Bumped by fill and stroke setters only, so a move or a fade re-sends no style. */
  styleVersion = 0;
  color?: Rgba;
  gradient?: Gradient;
  strokeColor?: Rgba;
  width?: number;
  cap?: 'butt' | 'round' | 'square';
  join?: 'miter' | 'round' | 'bevel';
  dash?: number[];
  rule?: 'winding' | 'evenOdd';
  /** Closed outlines drawn after the commands, sent in one call: for a big path redrawn many times a second. */
  rings?: Rings;
  /** Closed smooth outlines drawn after the commands, sent in one call (particles, trails, marks). */
  curves?: Curves;
  moveTo(x: number, y: number): this {
    this.commands.push(['M', f(x), f(y)]);
    this.pathVersion++;
    this.version++;
    return this;
  }
  lineTo(x: number, y: number): this {
    this.commands.push(['L', f(x), f(y)]);
    this.pathVersion++;
    this.version++;
    return this;
  }
  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.commands.push(['C', f(x1), f(y1), f(x2), f(y2), f(x), f(y)]);
    this.pathVersion++;
    this.version++;
    return this;
  }
  close(): this {
    this.commands.push(['Z']);
    this.pathVersion++;
    this.version++;
    return this;
  }
  appendRect(x: number, y: number, w: number, h: number, rx = 0, ry = 0): this {
    this.commands.push(['R', f(x), f(y), f(w), f(h), f(rx), f(ry)]);
    this.pathVersion++;
    this.version++;
    return this;
  }
  appendCircle(x: number, y: number, rx: number, ry = rx): this {
    this.commands.push(['E', f(x), f(y), f(rx), f(ry)]);
    this.pathVersion++;
    this.version++;
    return this;
  }
  fill(r: number, g: number, b: number, a = 255): this {
    this.color = [r & 255, g & 255, b & 255, a & 255];
    this.gradient = undefined;
    this.styleVersion++;
    this.version++;
    return this;
  }
  fillGradient(gradient: Gradient): this {
    this.gradient = gradient;
    this.color = undefined;
    this.styleVersion++;
    this.version++;
    return this;
  }
  strokeFill(r: number, g: number, b: number, a = 255): this {
    this.strokeColor = [r & 255, g & 255, b & 255, a & 255];
    this.styleVersion++;
    this.version++;
    return this;
  }
  strokeWidth(value: number): this {
    this.width = f(value);
    this.styleVersion++;
    this.version++;
    return this;
  }
  strokeCap(value: 'butt' | 'round' | 'square'): this {
    this.cap = value;
    this.styleVersion++;
    this.version++;
    return this;
  }
  strokeJoin(value: 'miter' | 'round' | 'bevel'): this {
    this.join = value;
    this.styleVersion++;
    this.version++;
    return this;
  }
  strokeDash(value: number[]): this {
    this.dash = value.map(f);
    this.styleVersion++;
    this.version++;
    return this;
  }
  fillRule(value: 'winding' | 'evenOdd'): this {
    this.rule = value;
    this.styleVersion++;
    this.version++;
    return this;
  }
  reset(): this {
    this.commands = [];
    this.pathVersion++;
    this.version++;
    return this;
  }
  /** Takes its curved outlines from `curves`, as they are now; call again whenever they change. */
  curved(curves: Curves): this {
    this.curves = curves;
    this.pathVersion++;
    this.version++;
    return this;
  }
  /** Takes its outlines from `rings`, as they are now; call again whenever they change. */
  outline(rings: Rings): this {
    this.rings = rings;
    this.pathVersion++;
    this.version++;
    return this;
  }
}
export class SceneNode extends PaintNode {
  readonly type = 'scene' as const;
  private list: PaintNode[] = [];
  /** Changes in child order or visibility, separate from poses and other paint changes. */
  childrenRevision = 0;
  /** Its children in paint order. Setting a new list marks it changed; change it in place only through `add`. */
  get children(): PaintNode[] {
    return this.list;
  }
  set children(list: PaintNode[]) {
    this.list = list;
    this.childrenRevision++;
    this.touch();
  }
  shade?: Shade;
  /**
   * For a long painter's list whose order changes every frame: the band of each child (non-decreasing, below
   * `count`). The adapter keeps one native scene a band and sends again only the bands whose order changed, since
   * ThorVG re-prepares whatever is added to a scene. Set together with `children`.
   */
  bands?: { count: number; of: number[] };
  /** Dims everything under this scene toward a tone; with nothing, shows it plain again. */
  shaded(shade?: Shade): this {
    if (shade === this.shade) return this;
    this.shade = shade;
    this.version++;
    return this;
  }
  add(paint: PaintNode): this {
    this.children.push(paint);
    this.childrenRevision++;
    this.bands = undefined;
    this.version++;
    return this;
  }
  remove(paint?: PaintNode): this {
    this.children = paint ? this.children.filter((child) => child !== paint) : [];
    this.bands = undefined;
    this.version++;
    return this;
  }
}
/** Owns finished vector shapes. Their geometry, style and visibility stay fixed for this layer's lifetime.
 * Its shapes have no clip or mask dependencies. The layer itself can move, fade, or inherit a new shade. */
export class StaticShapeLayer extends SceneNode {
  constructor(shapes: ShapeNode[]) {
    super();
    this.children = shapes;
  }
}
export class TextNode extends PaintNode {
  readonly type = 'text' as const;
  text = '';
  font = 'DejaVuSans';
  size = 14;
  color: Rgba = [255, 255, 255, 255];
  stroke?: { width: number; color: Rgb };
  outline(width: number, r: number, g: number, b: number): this {
    this.stroke = { width: f(width), color: [r, g, b] };
    this.version++;
    return this;
  }
}
export class PictureNode extends PaintNode {
  readonly type = 'picture' as const;
  dataVersion = 0;
  source?: PictureNode;
  displayWidth?: number;
  displayHeight?: number;
  constructor(
    public data: Uint8Array,
    public width: number,
    public height: number,
    public colorSpace: 'ABGR8888' | 'ARGB8888' | 'ABGR8888S' | 'ARGB8888S' = 'ABGR8888',
  ) {
    super();
  }
  load(data: Uint8Array, width = this.width, height = this.height): this {
    this.data = data;
    this.width = width;
    this.height = height;
    this.dataVersion++;
    this.version++;
    return this;
  }
  size(width: number, height: number): this {
    this.displayWidth = f(width);
    this.displayHeight = f(height);
    this.version++;
    return this;
  }
  duplicate(): PictureNode {
    const copy = new PictureNode(this.data, this.width, this.height, this.colorSpace);
    copy.source = this;
    copy.displayWidth = this.displayWidth;
    copy.displayHeight = this.displayHeight;
    copy.matrix = this.matrix;
    copy.alpha = this.alpha;
    copy.blending = this.blending;
    return copy;
  }
}
export class SvgPictureNode extends PaintNode {
  readonly type = 'svg' as const;
  displayWidth?: number;
  displayHeight?: number;
  constructor(readonly svg: string) {
    super();
  }
  size(width: number, height: number): this {
    this.displayWidth = f(width);
    this.displayHeight = f(height);
    this.version++;
    return this;
  }
}
export class AnimationNode extends PaintNode {
  readonly type = 'animation' as const;
  currentFrame = 0;
  constructor(readonly json: string) {
    super();
  }
  frame(value: number): this {
    this.currentFrame = f(value);
    this.version++;
    return this;
  }
}
export function serializePaint(node: PaintNode): unknown {
  const base = {
    type: node.type,
    matrix: node.matrix,
    alpha: node.alpha,
    blend: node.blending,
    ...(node.clipper ? { clip: serializePaint(node.clipper) } : {}),
    ...(node.masking
      ? { mask: { method: node.masking.method, paint: serializePaint(node.masking.paint) } }
      : {}),
  };
  if (node instanceof ShapeNode)
    return {
      ...base,
      commands: node.commands,
      ...(node.color ? { color: node.color } : {}),
      ...(node.gradient ? { gradient: node.gradient } : {}),
      ...(node.strokeColor ? { strokeColor: node.strokeColor } : {}),
      ...(node.width !== undefined ? { width: node.width } : {}),
      ...(node.cap ? { cap: node.cap } : {}),
      ...(node.join ? { join: node.join } : {}),
      ...(node.dash ? { dash: node.dash } : {}),
      ...(node.rule ? { rule: node.rule } : {}),
    };
  if (node instanceof SceneNode) return { ...base, children: node.children.map(serializePaint) };
  if (node instanceof TextNode)
    return {
      ...base,
      text: node.text,
      font: node.font,
      size: node.size,
      color: node.color,
      ...(node.stroke ? { outline: node.stroke } : {}),
    };
  if (node instanceof PictureNode)
    return {
      ...base,
      width: node.width,
      height: node.height,
      colorSpace: node.colorSpace,
      pixels: Array.from(node.data),
    };
  if (node instanceof SvgPictureNode)
    return { ...base, svg: node.svg, width: node.displayWidth, height: node.displayHeight };
  if (node instanceof AnimationNode) return { ...base, json: node.json, frame: node.currentFrame };
  throw new Error('Unsupported native paint node.');
}
