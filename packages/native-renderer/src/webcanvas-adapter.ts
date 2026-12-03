import type {
  Paint,
  Shape,
  Scene,
  Text,
  Picture,
  Animation,
  Accessor,
  ThorVGNamespace,
} from '@thorvg/webcanvas';
import type { Rings } from './outline-rings';
import type { Curves } from './outline-curves';
import {
  PaintNode,
  ShapeNode,
  SceneNode,
  StaticShapeLayer,
  TextNode,
  PictureNode,
  AnimationNode,
  SvgPictureNode,
  type Blend,
  type Matrix,
  type Gradient,
  type Rgba,
  type Shade,
  identity,
  evenShade,
  shadeWithin,
  nextPass,
} from './paint';
interface Entry {
  /** The node it was made for; none for a band scene. */
  node?: PaintNode;
  paint: Paint;
  version: number;
  animation?: Animation;
  dataVersion?: number;
  childPaints?: Paint[];
  pathVersion?: number;
  styleVersion?: number;
  gradient?: Gradient;
  matrix?: Matrix;
  opacity?: number;
  blending?: Blend;
  children?: PaintNode[];
  childrenRevision?: number;
  /** Shade last sent into the children of an ordinary scene. */
  childShade?: Shade;
  clipper?: PaintNode;
  masking?: PaintNode;
  maskMethod?: 'alpha' | 'inverseAlpha';
  hitShapes?: { version: number; paints: Paint[] };
  /** The shade its colours were last sent with, and the one laid over it whole. */
  shade?: Shade;
  effect?: Shade;
  /** A banded scene's native band scenes, in order; each holds its run of the painter's list. */
  bands?: Entry[];
  /** True for a band scene: not in `entries`, owned by its banded scene. */
  band?: boolean;
  /** The pass of `sync` in which it, or anything under it, last changed. */
  changedAt?: number;
  /** The paint passes (`nextPass`) in which it was last sent: unchanged since, it is not visited again. */
  synced?: number;
}
export const toned = (color: Rgba, shade?: Shade): Rgba => {
  if (!shade) return color;
  const k = shade.strength / 255,
    mix = (from: number, to: number) => Math.round(from + (to - from) * k);
  return [mix(color[0], shade.tone[0]), mix(color[1], shade.tone[1]), mix(color[2], shade.tone[2]), color[3]];
};
/** Where a rise eases from its foot to its top, as shares of its height and of the way: smooth at both ends. */
const riseSteps = [0, 1 / 3, 2 / 3, 1].map((t) => ({ t, w: t * t * (3 - 2 * t) }));
/** The colour of a gradient at `offset`, held at its ends. */
function colourAt(stops: readonly { offset: number; color: Rgba }[], offset: number): Rgba {
  if (offset <= stops[0].offset) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1],
      b = stops[i];
    if (offset > b.offset) continue;
    const k = b.offset > a.offset ? (offset - a.offset) / (b.offset - a.offset) : 1;
    return [0, 1, 2, 3].map((c) => Math.round(a.color[c] + (b.color[c] - a.color[c]) * k)) as unknown as Rgba;
  }
  return stops[stops.length - 1].color;
}
/** One kept matrix for WebCanvas, which copies it into its own memory at once: a crowd moves a thousand a frame. */
const sent = { e11: 1, e12: 0, e13: 0, e21: 0, e22: 1, e23: 0, e31: 0, e32: 0, e33: 1 };
function matrix(value: Matrix) {
  sent.e11 = value[0];
  sent.e12 = value[1];
  sent.e13 = value[2];
  sent.e21 = value[3];
  sent.e22 = value[4];
  sent.e23 = value[5];
  sent.e31 = value[6];
  sent.e32 = value[7];
  sent.e33 = value[8];
  return sent;
}
let rasterGeneration = 0;
/** Paths up to this many points or commands reuse their lists between calls. */
const keptSize = 256;
/** A restored WebGL context cannot reuse textures uploaded by the lost context. */
export function invalidateWebCanvasRasterResources(): void {
  rasterGeneration++;
}
/** Mechanical native-paint API adaptation; it does not invent rendering geometry or style. */
export class WebCanvasAdapter {
  private entries = new Map<PaintNode, Entry>();
  private lastSweepSize = 0;
  private parents = new WeakMap<Paint, Entry>();
  private ringPairs: number[][] = [];
  /** Point lists and command bytes of a few hundred entries kept by their exact length: a figure's outlines are sent
   * every frame, and WebCanvas reads a list to its length. */
  private pairsBySize = new Map<number, number[][]>();
  private bytesBySize = new Map<number, Uint8Array>();
  /** A list of `count` [x, y] pairs to fill, kept for the next path of that length when it is short. */
  private pairList(count: number): number[][] {
    if (count > keptSize) {
      const pairs = this.ringPairs;
      while (pairs.length < count) pairs.push([0, 0]);
      return count === pairs.length ? pairs : pairs.slice(0, count);
    }
    let pairs = this.pairsBySize.get(count);
    if (!pairs) this.pairsBySize.set(count, (pairs = Array.from({ length: count }, () => [0, 0])));
    return pairs;
  }
  /** Command bytes of `count` entries, kept likewise. */
  private byteList(count: number): Uint8Array {
    if (count > keptSize) return new Uint8Array(count);
    let bytes = this.bytesBySize.get(count);
    if (!bytes) this.bytesBySize.set(count, (bytes = new Uint8Array(count)));
    return bytes;
  }
  private rasterGeneration = rasterGeneration;
  private hitAccessor?: Accessor;
  /** Passes of `sync` from the top, and how deep the current one is. */
  private pass = 0;
  private depth = 0;
  /** The paint pass this one runs in (`nextPass`), and whether it sends everything (after a lost context). */
  private paintPass = 0;
  private everything = false;
  constructor(readonly tvg: ThorVGNamespace) {}
  /**
   * `shade` is what a scene above asks of the colours below it; a scene's own shade takes its place. A node with
   * nothing changed in or under it since it was last sent, under the same shade, is not visited at all.
   */
  sync(node: PaintNode, shade?: Shade): Paint {
    if (this.depth++ === 0) {
      this.pass++;
      this.paintPass = nextPass();
      this.everything = this.rasterGeneration !== rasterGeneration;
    }
    try {
      const entry = this.entries.get(node);
      if (
        entry?.synced !== undefined &&
        !this.everything &&
        node.changed < entry.synced &&
        entry.shade === shade
      )
        return entry.paint;
      const paint = this.syncNode(node, shade);
      this.entries.get(node)!.synced = this.paintPass;
      return paint;
    } finally {
      this.depth--;
    }
  }
  /** Whether the native paint of `entry` changed in this pass: its own state, or anything under it. */
  private changed(entry: Entry | undefined): boolean {
    return entry?.changedAt === this.pass;
  }
  private syncNode(node: PaintNode, shade?: Shade): Paint {
    if (this.rasterGeneration !== rasterGeneration) {
      this.rasterGeneration = rasterGeneration;
      for (const [paint, entry] of this.entries)
        if (paint instanceof PictureNode) entry.dataVersion = undefined;
    }
    let entry = this.entries.get(node);
    if (!entry) {
      let animation: Animation | undefined;
      let paint: Paint;
      if (node instanceof AnimationNode) {
        animation = new this.tvg.Animation().load(node.json);
        if (!animation.picture) {
          animation.dispose();
          throw new Error('Cannot load native building animation.');
        }
        paint = animation.picture;
      } else if (node instanceof SvgPictureNode)
        paint = new this.tvg.Picture().load(node.svg, { type: 'svg' });
      else if (node instanceof PictureNode) paint = this.rawPicture(node);
      else
        paint =
          node instanceof ShapeNode
            ? new this.tvg.Shape()
            : node instanceof SceneNode
              ? new this.tvg.Scene()
              : new this.tvg.Text();
      entry = {
        node,
        paint,
        animation,
        version: -1,
        dataVersion: node instanceof PictureNode ? node.dataVersion : undefined,
      };
      this.entries.set(node, entry);
      this.made++;
      entry.changedAt = this.pass;
    }
    if (node instanceof PictureNode && entry.dataVersion !== node.dataVersion) {
      // WebCanvas's public raw loader copies its pixels. Detach the old picture
      // before replacing it, so its clip/mask targets can be rebound safely.
      const replacement = this.rawPicture(node);
      const parent = this.parents.get(entry.paint);
      if (parent) this.detachFrom(parent, entry.paint);
      entry.paint.dispose();
      entry.paint = replacement;
      entry.dataVersion = node.dataVersion;
      entry.version = -1;
      entry.matrix = undefined;
      entry.opacity = undefined;
      entry.blending = undefined;
      entry.clipper = undefined;
      entry.masking = undefined;
      entry.maskMethod = undefined;
      entry.changedAt = this.pass;
    }
    if (node instanceof SceneNode && node.bands?.of.length === node.children.length && entry.paint instanceof this.tvg.Scene)
      this.syncBands(node, entry, shade); // A banded scene is the world's painter list: never itself picked.
    else if (node instanceof SceneNode) {
      if (entry.bands) this.unband(entry);
      // Detached children invalidate entry.children. A changed shade must reach the vector fills.
      if (node instanceof StaticShapeLayer && entry.children && entry.version === node.version &&
          entry.shade === shade && !node.clipper && !node.masking)
        return entry.paint;
      const below = node.shade ? (node.shade.whole ? undefined : node.shade) : shade;
      this.syncChildren(node, entry, below);
    }
    if (node.clipper) {
      node.clipper.heldBy(node);
      this.sync(node.clipper);
    }
    if (node.masking) {
      node.masking.paint.heldBy(node);
      this.sync(node.masking.paint);
    }
    if (node.clipper && this.changed(this.entries.get(node.clipper))) entry.changedAt = this.pass;
    if (entry.version === node.version && entry.shade === shade) return entry.paint;
    entry.changedAt = this.pass;
    if (node instanceof AnimationNode) entry.animation!.frame(node.currentFrame);
    if (
      (node instanceof PictureNode || node instanceof SvgPictureNode) &&
      node.displayWidth !== undefined &&
      node.displayHeight !== undefined
    )
      (entry.paint as Picture).size(node.displayWidth, node.displayHeight);
    if (node instanceof ShapeNode) {
      // Only a changed outline or style is sent again; a moved or faded shape keeps both.
      const path = entry.pathVersion !== node.pathVersion,
        recolour = entry.shade !== shade;
      if (entry.paint instanceof this.tvg.Shape && (path || recolour || entry.styleVersion !== node.styleVersion))
        this.shape(entry.paint, node, path, entry, shade, recolour);
      entry.pathVersion = node.pathVersion;
      entry.styleVersion = node.styleVersion;
    }
    entry.shade = shade;
    if (node instanceof SceneNode && entry.paint instanceof this.tvg.Scene) {
      const whole = node.shade?.whole ? node.shade : undefined;
      if (whole !== entry.effect) {
        entry.paint.resetEffects();
        // Black and white alike: every colour moves toward the one tone, as a recoloured shape does.
        if (whole) entry.paint.tint(...whole.tone, ...whole.tone, Math.round((whole.strength / 255) * 100));
        entry.effect = whole;
      }
    }
    if (node instanceof TextNode && entry.paint instanceof this.tvg.Text) this.text(entry.paint, node);
    const previousMatrix = entry.matrix ?? identity,
      now = node.matrix;
    if (now !== previousMatrix)
      for (let i = 0; i < 9; ++i)
        if (now[i] !== previousMatrix[i]) {
          entry.paint.transform(matrix(now));
          break;
        }
    entry.matrix = node.matrix;
    const alpha = node instanceof TextNode ? Math.trunc((node.alpha * node.color[3]) / 255) : node.alpha;
    if (alpha !== (entry.opacity ?? 255)) entry.paint.opacity(alpha);
    entry.opacity = alpha;
    if (node.blending !== (entry.blending ?? 'normal')) entry.paint.blend(this.blend(node.blending));
    entry.blending = node.blending;
    if (node.clipper && entry.clipper !== node.clipper) {
      entry.paint.clip(this.sync(node.clipper));
      entry.clipper = node.clipper;
    }
    if (node.masking && (entry.masking !== node.masking.paint || entry.maskMethod !== node.masking.method)) {
      entry.paint.mask(
        this.sync(node.masking.paint),
        node.masking.method === 'alpha' ? this.tvg.MaskMethod.Alpha : this.tvg.MaskMethod.InvAlpha,
      );
      entry.masking = node.masking.paint;
      entry.maskMethod = node.masking.method;
    }
    entry.version = node.version;
    return entry.paint;
  }
  private syncChildren(node: SceneNode, entry: Entry, below?: Shade): void {
    // Translating a whole figure also translates its native children. Visit them only for changes
    // to their paints, membership or inherited shade.
    const stableShade = !this.everything && entry.childShade === below, lastSync = entry.synced ?? -1;
    if (stableShade && entry.children && node.childrenRevision === entry.childrenRevision &&
        node.descendantsChanged < lastSync) return;
    const revision = node.childrenRevision, shown = visibleChildren(node, entry), reordered = shown !== entry.children;
    // Detach before syncing nested scenes. ThorVG cannot clear a parent while
    // an attached child holds new, unprepared paints.
    if (reordered) this.retainChildren(entry, shown, 0, shown.length);
    let children: Paint[] | undefined;
    for (let i = 0; i < shown.length; i++) {
      const child = shown[i];
      if (!reordered && stableShade && child.changed < lastSync) continue;
      const paint = this.sync(child, child instanceof SceneNode ? shadeWithin(below, child.matrix) : below);
      if (this.changed(this.entries.get(child))) entry.changedAt = this.pass;
      if (paint !== entry.childPaints?.[i]) {
        children ??= [...(entry.childPaints ?? [])];
        children[i] = paint;
      }
    }
    if (
      (reordered || !entry.children || children) &&
      entry.paint instanceof this.tvg.Scene
    ) {
      const paints = children ?? entry.childPaints ?? [];
      const old = entry.childPaints ?? [];
      let keep = 0;
      while (keep < old.length && old[keep] === paints[keep] && this.parents.get(old[keep]) === entry) ++keep;
      for (let i = keep; i < old.length; ++i) {
        if (this.parents.get(old[i]) !== entry) continue;
        entry.paint.remove(old[i]);
        this.parents.delete(old[i]);
      }
      for (let i = keep; i < paints.length; ++i) {
        const child = paints[i];
        // Native detach happens immediately; the retained TS tree reconciles at
        // frame end. Detach a reused figure from its previous native row first.
        const previous = this.parents.get(child);
        if (previous && previous !== entry) this.detachFrom(previous, child);
        entry.paint.add(child);
        this.parents.set(child, entry);
      }
      entry.children = shown;
      entry.childPaints = paints;
      entry.changedAt = this.pass;
    }
    entry.childrenRevision = revision;
    entry.childShade = below;
  }
  private detachFrom(parent: Entry, child: Paint): void {
    (parent.paint as Scene).remove(child);
    this.parents.delete(child);
    if (!parent.band) {
      parent.children = undefined;
      // It lays its children again the next time it is sent, so it must be visited then.
      parent.node?.touch();
      return;
    }
    const at = parent.childPaints!.indexOf(child);
    if (at >= 0) {
      parent.childPaints!.splice(at, 1);
      parent.children!.splice(at, 1);
    }
  }
  /** Drops a band's natives from `keep` on. */
  private cutBand(band: Entry, keep: number): void {
    const paints = band.childPaints!;
    for (let i = keep; i < paints.length; i++)
      if (this.parents.get(paints[i]) === band) {
        (band.paint as Scene).remove(paints[i]);
        this.parents.delete(paints[i]);
      }
    paints.length = keep;
    band.children!.length = keep;
  }
  /** Keep the prefix of the desired draw list that already exists in native order. */
  private retainChildren(entry: Entry, shown: PaintNode[], from: number, to: number): void {
    const old = entry.children ??= [], natives = entry.childPaints ??= [];
    if (!entry.band && natives.length > 1 && (from === to || !old.includes(shown[from]))) {
      for (const paint of natives) if (this.parents.get(paint) === entry) this.parents.delete(paint);
      (entry.paint as Scene).clear();
      old.length = natives.length = 0;
      return;
    }
    let keep = 0;
    for (let i = 0; i < natives.length; ++i) {
      const paint = natives[i];
      if (this.parents.get(paint) !== entry) continue;
      if (from + keep < to && old[i] === shown[from + keep]) {
        old[keep] = old[i];
        natives[keep++] = paint;
      } else {
        (entry.paint as Scene).remove(paint);
        this.parents.delete(paint);
      }
    }
    old.length = natives.length = keep;
  }
  /**
   * A band's native scene supports removal and append. Keep the longest prefix of the new order already
   * present in the old order, even when a unit has left from the middle.
   */
  private syncBands(node: SceneNode, entry: Entry, shade?: Shade): void {
    const scene = entry.paint as Scene,
      { count, of } = node.bands!,
      below = node.shade ? (node.shade.whole ? undefined : node.shade) : shade;
    if (!entry.bands) {
      for (const previous of entry.childPaints ?? [])
        if (this.parents.get(previous) === entry) this.parents.delete(previous);
      scene.clear();
      entry.childPaints = [];
      entry.children = undefined;
      entry.bands = [];
    }
    const bands = entry.bands;
    while (bands.length < count) {
      const band: Entry = { paint: new this.tvg.Scene(), version: 0, children: [], childPaints: [], band: true };
      scene.add(band.paint);
      bands.push(band);
    }
    const syncChild = (child: PaintNode) =>
      this.sync(child, child instanceof SceneNode ? shadeWithin(below, child.matrix) : below);
    const revision = node.childrenRevision, shown = visibleChildren(node, entry);
    if (shown === entry.children) {
      // Only poses changed. A child whose native paint was replaced has left its band: lay the bands again.
      let replaced = false;
      for (const child of shown) {
        const paint = syncChild(child);
        if (!this.parents.has(paint)) replaced = true;
      }
      if (!replaced) {
        entry.childrenRevision = revision;
        return;
      }
    }
    const bandOf: number[] = [];
    let last = 0;
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (child.alpha === 0) continue;
      last = Math.min(count - 1, Math.max(last, of[i]));
      bandOf.push(last);
    }
    if (entry.children && bands.length > 1) keepPainterBands(shown, bandOf, bands);
    // Detach before syncing children (see the trap noted in `sync`).
    const starts = new Array<number>(bands.length + 1).fill(shown.length);
    for (let i = shown.length - 1; i >= 0; i--) starts[bandOf[i]] = i;
    for (let b = bands.length - 1; b >= 0; b--) starts[b] = Math.min(starts[b], starts[b + 1]);
    for (let b = 0; b < bands.length; ++b) this.retainChildren(bands[b], shown, starts[b], starts[b + 1]);
    const paints = shown.map(syncChild);
    for (let b = 0; b < bands.length; b++) {
      const band = bands[b],
        from = starts[b],
        length = starts[b + 1] - from;
      let keep = 0;
      while (keep < band.childPaints!.length && keep < length && band.childPaints![keep] === paints[from + keep]) keep++;
      if (keep < band.childPaints!.length) this.cutBand(band, keep);
      for (let k = keep; k < length; k++) {
        const paint = paints[from + k],
          previous = this.parents.get(paint);
        if (previous && previous !== band) this.detachFrom(previous, paint);
        (band.paint as Scene).add(paint);
        this.parents.set(paint, band);
        band.childPaints!.push(paint);
        band.children!.push(shown[from + k]);
      }
    }
    entry.children = shown;
    entry.childrenRevision = revision;
  }
  /** Back to a plain list: the band scenes are emptied and taken away. */
  private unband(entry: Entry): void {
    const scene = entry.paint as Scene;
    for (const band of entry.bands ?? []) {
      this.cutBand(band, 0);
      scene.remove(band.paint);
      band.paint.dispose();
    }
    entry.bands = undefined;
    entry.children = undefined;
    entry.childPaints = [];
  }
  get retainedPaintCount(): number {
    return this.entries.size;
  }
  /** Read only the native geometry prepared by the last Canvas update. Never sync while picking. */
  intersectsRendered(node: PaintNode, region: { x: number; y: number; w: number; h: number }): boolean {
    if (!node.alpha) return false;
    const entry = this.entries.get(node);
    if (!entry) return false;
    if (entry.paint.intersects(region.x, region.y, region.w, region.h, true)) return true;
    // The pinned SDK's Lottie Picture root can miss transformed children. Its
    // actual prepared leaf shapes still carry the full ancestor/clip transform.
    if (node instanceof AnimationNode) this.prepareHitTest(node);
    if (
      entry.hitShapes?.paints.some((paint) => paint.intersects(region.x, region.y, region.w, region.h, true))
    )
      return true;
    return node instanceof SceneNode && node.children.some((child) => this.intersectsRendered(child, region));
  }
  /** Borrowed wrappers are frame-scoped; collecting them never changes native ownership. */
  prepareHitTest(node: PaintNode): void {
    const entry = this.entries.get(node);
    if (!entry || !node.alpha) return;
    if (node instanceof AnimationNode && entry.hitShapes?.version !== node.version) {
      const paints: Paint[] = [];
      this.hitAccessor ??= new this.tvg.Accessor();
      this.hitAccessor.set(entry.paint, (paint) => {
        if (paint instanceof this.tvg.Shape || paint instanceof this.tvg.Text) paints.push(paint);
        return true;
      });
      entry.hitShapes = { version: node.version, paints };
    }
    if (node instanceof SceneNode) node.children.forEach((child) => this.prepareHitTest(child));
  }
  pictureCorners(node: PictureNode) {
    return this.entries.get(node)?.paint.bounds({ oriented: true });
  }
  renderedBounds(node: PaintNode): { x: number; y: number; w: number; h: number } | null {
    const paint = this.entries.get(node)?.paint;
    if (!paint) return null;
    const bounds = paint.bounds();
    return Number.isFinite(bounds.x + bounds.y + bounds.width + bounds.height)
      ? { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height }
      : null;
  }
  /**
   * The pass of `sync` in which a node's native paint, or anything under it, last changed: while it is the same,
   * the node is drawn as it was (moved only with what holds it). -1 for a node not synced.
   */
  changedAt(node: PaintNode): number {
    return this.entries.get(node)?.changedAt ?? -1;
  }
  /** Native paints made since the last sweep: all that a sweep could possibly release. */
  private made = 0;
  /**
   * Bound the number of new native paints between sweeps during travel or combat. A sweep walks every live node,
   * so it waits until what it could release is worth that walk: an eighth of what lives, and at least 128.
   */
  needsCollection(): boolean {
    return this.made >= Math.max(128, this.lastSweepSize / 8);
  }
  /** Whether any native paint was made since the last sweep: without one there is nothing to release. */
  get madeSinceSweep(): number {
    return this.made;
  }
  /** Call after syncing every live root to release paints detached by a rebuild. */
  collect(roots: readonly PaintNode[]): void {
    const live = new Set<PaintNode>();
    const visit = (node: PaintNode) => {
      if (live.has(node)) return;
      live.add(node);
      if (node instanceof SceneNode) node.children.forEach(visit);
      if (node instanceof PictureNode && node.source) visit(node.source);
      if (node.clipper) visit(node.clipper);
      if (node.masking) visit(node.masking.paint);
    };
    roots.forEach(visit);
    for (const [node, entry] of this.entries)
      if (!live.has(node)) this.discard(node, entry);
    this.lastSweepSize = this.entries.size;
    this.made = 0;
  }
  /** Release a removed scene whose child paints belong exclusively to it. Shared scene graphs use collect(). */
  discardOwned(node: PaintNode): void {
    const entry = this.entries.get(node);
    if (entry) this.discard(node, entry);
    if (node instanceof SceneNode) for (const child of node.children) this.discardOwned(child);
  }
  private discard(node: PaintNode, entry: Entry): void {
    // A hidden scene can keep its old native children until it next becomes visible.
    const parent = this.parents.get(entry.paint);
    if (parent) this.detachFrom(parent, entry.paint);
    this.release(entry);
    this.entries.delete(node);
  }
  dispose(): void {
    this.hitAccessor?.dispose();
    this.hitAccessor = undefined;
    for (const entry of this.entries.values()) this.release(entry);
    this.entries.clear();
  }
  private release(entry: Entry): void {
    for (const band of entry.bands ?? []) {
      for (const child of band.childPaints ?? []) if (this.parents.get(child) === band) this.parents.delete(child);
      band.paint.dispose();
    }
    for (const child of entry.childPaints ?? [])
      if (this.parents.get(child) === entry) this.parents.delete(child);
    if (entry.animation) entry.animation.dispose();
    else entry.paint.dispose();
  }
  private rawPicture(node: PictureNode): Paint {
    if (node.source) return this.sync(node.source).duplicate();
    return new this.tvg.Picture().load(node.data, {
      type: 'raw',
      width: node.width,
      height: node.height,
      colorSpace: this.tvg.ColorSpace[node.colorSpace],
    });
  }
  private blend(method: Blend) {
    return method === 'softLight'
      ? this.tvg.BlendMethod.SoftLight
      : method === 'add'
        ? this.tvg.BlendMethod.Add
        : method === 'multiply'
          ? this.tvg.BlendMethod.Multiply
          : method === 'screen'
            ? this.tvg.BlendMethod.Screen
            : this.tvg.BlendMethod.Normal;
  }
  /** Every outline of a shape in one call: corner pairs are kept between calls, so nothing is allocated per corner. */
  private rings(paint: Shape, rings: Rings): void {
    const corners = rings.used / 2,
      commands = this.byteList(corners + rings.count),
      pairs = this.pairList(corners),
      { MoveTo, LineTo, Close } = this.tvg.PathCommand;
    let c = 0,
      p = 0;
    for (let ring = 0; ring < rings.count; ++ring) {
      for (let k = rings.sizes[ring]; k > 0; --k, ++p) {
        const pair = pairs[p];
        pair[0] = rings.points[p * 2];
        pair[1] = rings.points[p * 2 + 1];
        commands[c++] = LineTo;
      }
      commands[c - rings.sizes[ring]] = MoveTo;
      commands[c++] = Close;
    }
    // WebCanvas copies the commands as bytes; a typed array saves it a conversion.
    paint.appendPath(commands as unknown as Parameters<Shape['appendPath']>[0], pairs);
  }
  /** Every curved outline of a shape in one call, its codes mapped once a call. */
  private curves(paint: Shape, curves: Curves): void {
    const { MoveTo, LineTo, CubicTo, Close } = this.tvg.PathCommand,
      codes = this.byteList(curves.commands),
      table = [MoveTo, LineTo, CubicTo, Close];
    for (let i = 0; i < curves.commands; i++) codes[i] = table[curves.codes[i]];
    paint.appendPath(codes as unknown as Parameters<Shape['appendPath']>[0], this.pairsOf(curves.points, curves.pointCount));
  }
  /** Points as the [x, y] pairs WebCanvas reads, from a pool kept between calls. */
  private pairsOf(points: ArrayLike<number>, count: number): number[][] {
    const pairs = this.pairList(count);
    for (let i = 0; i < count; i++) {
      const pair = pairs[i];
      pair[0] = points[i * 2];
      pair[1] = points[i * 2 + 1];
    }
    return pairs;
  }
  /** A path of moves, lines, curves and closes in one call; false when it holds anything else. */
  private plainPath(paint: Shape, commands: ShapeNode['commands']): boolean {
    let points = 0;
    for (const command of commands) {
      const kind = command[0];
      if (kind === 'C') points += 3;
      else if (kind === 'M' || kind === 'L') points += 1;
      else if (kind !== 'Z') return false;
    }
    const codes = this.byteList(commands.length),
      coordinates = this.pathPoints.length >= points * 2 ? this.pathPoints : (this.pathPoints = new Float32Array(points * 2));
    let p = 0;
    const { MoveTo, LineTo, CubicTo, Close } = this.tvg.PathCommand;
    commands.forEach((command, i) => {
      switch (command[0]) {
        case 'M':
        case 'L':
          codes[i] = command[0] === 'M' ? MoveTo : LineTo;
          coordinates[p++] = command[1];
          coordinates[p++] = command[2];
          break;
        case 'C':
          codes[i] = CubicTo;
          for (let k = 1; k <= 6; k++) coordinates[p++] = command[k] as number;
          break;
        default:
          codes[i] = Close;
      }
    });
    paint.appendPath(codes as unknown as Parameters<Shape['appendPath']>[0], this.pairsOf(coordinates, points));
    return true;
  }
  private pathPoints = new Float32Array(256);
  private shape(
    paint: Shape,
    node: ShapeNode,
    rebuildPath: boolean,
    entry: Entry,
    shade?: Shade,
    recolour = false,
  ): void {
    if (rebuildPath) {
      paint.reset();
      if (node.commands.length && !this.plainPath(paint, node.commands))
      for (const command of node.commands) {
        switch (command[0]) {
          case 'M':
            paint.moveTo(command[1], command[2]);
            break;
          case 'L':
            paint.lineTo(command[1], command[2]);
            break;
          case 'C':
            paint.cubicTo(command[1], command[2], command[3], command[4], command[5], command[6]);
            break;
          case 'Z':
            paint.close();
            break;
          case 'R':
            paint.appendRect(command[1], command[2], command[3], command[4], {
              rx: command[5],
              ry: command[6],
            });
            break;
          case 'E':
            paint.appendCircle(command[1], command[2], command[3], command[4]);
            break;
        }
      }
      if (node.rings?.count) this.rings(paint, node.rings);
      if (node.curves?.commands) this.curves(paint, node.curves);
    }
    // Shape.reset() preserves fill and stroke. A height-dependent mist gradient follows the new outline.
    if (entry.styleVersion === node.styleVersion && !recolour && !shade?.rise) return;
    const local = shadeWithin(shade, node.matrix),
      risen = local?.rise ? this.risen(node, local) : undefined,
      even = local && evenShade(local);
    if (risen) {
      paint.fill(risen);
      risen.dispose();
    } else {
      if (node.color) paint.fill(...toned(node.color, even));
      if (node.gradient && (node.gradient !== entry.gradient || recolour || local?.rise)) {
        const g = node.gradient,
          c = g.coordinates;
        const gradient =
          g.type === 'linear'
            ? new this.tvg.LinearGradient(c[0], c[1], c[2], c[3])
            : new this.tvg.RadialGradient(c[0], c[1], c[2], c[3], c[4], c[5]);
        for (const stop of g.stops) gradient.addStop(stop.offset, [...toned(stop.color, even)]);
        paint.fill(gradient);
        gradient.dispose();
      }
    }
    entry.gradient = node.gradient;
    if (node.width !== undefined) paint.stroke(node.width);
    if (node.strokeColor) paint.stroke({ color: [...toned(node.strokeColor, even)] });
    if (node.cap)
      paint.stroke({
        cap:
          node.cap === 'round'
            ? this.tvg.StrokeCap.Round
            : node.cap === 'square'
              ? this.tvg.StrokeCap.Square
              : this.tvg.StrokeCap.Butt,
      });
    if (node.join)
      paint.stroke({
        join:
          node.join === 'round'
            ? this.tvg.StrokeJoin.Round
            : node.join === 'bevel'
              ? this.tvg.StrokeJoin.Bevel
              : this.tvg.StrokeJoin.Miter,
      });
    if (node.dash) paint.stroke({ dash: node.dash });
    if (node.rule)
      paint.fillRule(node.rule === 'evenOdd' ? this.tvg.FillRule.EvenOdd : this.tvg.FillRule.Winding);
  }
  /**
   * A shape's fill under mist lying on the ground: one gradient down the shape that is as dim as the shade's
   * foot below its foot and as its top above, over the shape's own colour or its own vertical gradient. Null
   * where the fill cannot be told by height (a radial or slanted gradient): it is then shaded evenly.
   */
  private risen(node: ShapeNode, shade: Shade): InstanceType<ThorVGNamespace['LinearGradient']> | undefined {
    const rise = shade.rise!,
      mist = riseSteps.map(({ t, w }) => ({
        y: rise.foot - rise.height * (1 - t),
        strength: rise.top + (shade.strength - rise.top) * w,
      })),
      heights = mist.map((step) => step.y);
    let own: (y: number) => Rgba,
      x = 0;
    const g = node.gradient;
    if (g) {
      const [x1, y1, x2, y2] = g.coordinates;
      if (g.type !== 'linear' || x1 !== x2 || y1 === y2) return undefined;
      const stops = [...g.stops].sort((a, b) => a.offset - b.offset);
      x = x1;
      for (const stop of stops) heights.push(y1 + stop.offset * (y2 - y1));
      own = (y) => colourAt(stops, (y - y1) / (y2 - y1));
    } else if (node.color) {
      const color = node.color;
      own = () => color;
    } else return undefined;
    const ys = [...new Set(heights)].sort((a, b) => a - b),
      low = ys[0],
      high = ys[ys.length - 1];
    if (!(high - low > 0.01)) return undefined;
    const strengthAt = (y: number): number => {
      if (y <= mist[0].y) return mist[0].strength;
      for (let i = 1; i < mist.length; i++)
        if (y <= mist[i].y)
          return (
            mist[i - 1].strength +
            ((mist[i].strength - mist[i - 1].strength) * (y - mist[i - 1].y)) / (mist[i].y - mist[i - 1].y)
          );
      return mist[mist.length - 1].strength;
    };
    const gradient = new this.tvg.LinearGradient(x, low, x, high);
    for (const y of ys)
      gradient.addStop((y - low) / (high - low), [...toned(own(y), { tone: shade.tone, strength: strengthAt(y) })]);
    return gradient;
  }
  private text(paint: Text, node: TextNode): void {
    paint
      .font(node.font)
      .fontSize(node.size)
      .text(node.text)
      .fill(node.color[0], node.color[1], node.color[2]);
    if (node.stroke) paint.outline(node.stroke.width, ...node.stroke.color);
  }
}

/** Keep the submitted list while poses change. A hidden child still reports when it becomes visible. */
function visibleChildren(node: SceneNode, entry: Entry): PaintNode[] {
  const previous = entry.children;
  if (previous && entry.childrenRevision === node.childrenRevision) return previous;
  let shown: PaintNode[] | undefined = previous ? undefined : [], visible = 0;
  for (const child of node.children) {
    child.heldBy(node);
    if (child.alpha === 0) continue;
    if (!shown && child !== previous![visible]) shown = previous!.slice(0, visible);
    shown?.push(child);
    visible++;
  }
  return shown ?? (previous!.length === visible ? previous! : previous!.slice(0, visible));
}

/**
 * Choose nearby seams in a native painter list that leave the most paints attached. Moving figures
 * can pass a depth boundary together while keeping exactly the same order on screen.
 * ThorVG can remove anywhere and append at the end of a scene. So in each band we can retain a
 * consecutive run of the new order, ascending in the old order. Newcomers before that run can be
 * appended to an earlier band. Depth gives their preferred band where there is room.
 */
function keepPainterBands(shown: PaintNode[], preferred: number[], bands: Entry[]): void {
  const position = new Map<PaintNode, number>(), bandAt: number[] = [];
  for (let b = 0; b < bands.length; ++b)
    for (const child of bands[b].children!) {
      position.set(child, bandAt.length);
      bandAt.push(b);
    }
  const length = new Uint32Array(shown.length + 1), predecessor = new Uint32Array(shown.length + 1);
  // Fenwick prefix maxima. For any band, find the longest retained sequence ending in an earlier
  // band in logarithmic time. Store frame indices plus one, with zero the empty sequence.
  const best = new Uint32Array(bands.length + 1);
  let end = 0, previousPosition = -1;
  for (let i = 0; i < shown.length; ++i) {
    const old = position.get(shown[i]) ?? -1, band = bandAt[old];
    // On a pan or a growing crowd, a distant retained tree can pin hundreds of newcomers in one
    // band for the rest of the fight. Let that tree move once to open space for later reorders.
    if (old >= 0 && Math.abs(band - preferred[i]) <= 16) {
      let from = bandAt[previousPosition] === band && previousPosition < old && length[i] ? i : 0;
      for (let k = band; k > 0; k -= k & -k)
        if (length[best[k]] > length[from]) from = best[k];
      // A retained paint in the first band must have room for everything drawn before it.
      if (from || band > 0 || i === 0) {
        const index = i + 1;
        predecessor[index] = from;
        length[index] = length[from] + 1;
        if (length[index] > length[end]) end = index;
        for (let k = band + 1; k < best.length; k += k & -k)
          if (length[index] > length[best[k]]) best[k] = index;
      }
    }
    previousPosition = old;
  }
  let lastBand = bands.length - 1;
  for (let i = shown.length - 1; i >= 0; --i) {
    if (end === i + 1) {
      preferred[i] = bandAt[position.get(shown[i])!];
      lastBand = preferred[i] - 1;
      end = predecessor[end];
    } else preferred[i] = Math.min(lastBand, preferred[i]);
  }
  for (let i = 1; i < shown.length; ++i) preferred[i] = Math.max(preferred[i - 1], preferred[i]);
}
