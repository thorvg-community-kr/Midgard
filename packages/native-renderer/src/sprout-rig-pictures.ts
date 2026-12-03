// Rigid pieces share their picture across every pose and outfit that uses the same ordered, coloured outlines.
import { identity, PictureNode, SceneNode, ShapeNode, type Command, type Shade } from './paint';
import { rasterUnitArt } from './monster-cards';
import type { WebCanvasAdapter } from './webcanvas-adapter';
import type { PickBounds } from './world-picking-types';

const outlines = new WeakMap<Command[], number>();
const images = new Map<string, PictureNode>();
const poses = new Map<string, PictureNode>();
const poseBytesLimit = 16 * 1024 * 1024;
let serial = 0, bytes = 0, remaining = 0, poseBytes = 0, remainingPoses = 0;
const mostBytes = 4 * 1024 * 1024;
export function beginRigPictures(): void {
  remaining = 4;
  remainingPoses = 3;
}
function keyOf(shapes: readonly ShapeNode[]): string {
  return shapes.map(shape => {
    let id = outlines.get(shape.commands);
    if (id === undefined) outlines.set(shape.commands, id = ++serial);
    return id + '/' + shape.color!.join(',');
  }).join('|');
}

/** A mount is rigid for its whole lifetime. Its bone keeps animating the same way with either drawing. */
export class RigidSproutMount extends SceneNode {
  private key?: string;
  private picture?: PictureNode | null;
  private pictured?: PictureNode[];
  constructor(private readonly shapes: ShapeNode[]) {
    super();
    this.children = shapes;
  }
  /** The original artwork for a whole posed picture, with this bone's current placement. */
  vectorDrawing(): SceneNode {
    const node = new SceneNode().transform(this.matrix);
    node.children = this.shapes;
    return node;
  }
  showPicture(enabled: boolean): boolean {
    if (!enabled) {
      if (this.children !== this.shapes) this.children = this.shapes;
      return true;
    }
    if (this.picture === undefined) {
      this.key ??= keyOf(this.shapes);
      let source = images.get(this.key);
      if (!source) {
        if (!remaining) return false;
        remaining--;
        // The bone's transform belongs to the instance, including when this is first made mid-stride.
        source = rasterUnitArt(this, undefined, 1, identity) ?? undefined;
        if (source) {
          images.set(this.key, source);
          bytes += source.data.byteLength;
          while (bytes > mostBytes) {
            const [first, image] = images.entries().next().value!;
            images.delete(first);
            bytes -= image.data.byteLength;
          }
        }
      }
      this.picture = source?.duplicate() ?? null;
      if (this.picture) this.pictured = [this.picture];
    }
    if (this.pictured && this.children !== this.pictured) this.children = this.pictured;
    return true;
  }
}

/** The WebGL picture samples its four neighbouring texels at the centre of each canvas pixel. */
function covered(picture: PictureNode, u: number, v: number): boolean {
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return false;
  const { data, width, height } = picture,
    x = u * width - 0.5, y = v * height - 0.5, ix = Math.floor(x), iy = Math.floor(y),
    x0 = Math.max(0, ix), x1 = Math.min(width - 1, ix + 1),
    y0 = Math.max(0, iy) * width, y1 = Math.min(height - 1, iy + 1) * width,
    dx = x - ix, dy = y - iy;
  const top = data[(y0 + x0) * 4 + 3] * (1 - dx) + data[(y0 + x1) * 4 + 3] * dx;
  const bottom = data[(y1 + x0) * 4 + 3] * (1 - dx) + data[(y1 + x1) * 4 + 3] * dx;
  return top * (1 - dy) + bottom * dy >= 128;
}

/** A sampled rig drawing keeps its original coloured pieces in their painted order. */
function posedDrawing(key: string, density: number, nodes: readonly SceneNode[]): PictureNode | undefined {
  const id = density + '|' + key;
  const saved = poses.get(id);
  if (saved) {
    poses.delete(id);
    poses.set(id, saved);
    return saved;
  }
  if (!remainingPoses) return;
  remainingPoses--;
  const drawing = new SceneNode();
  for (const node of nodes)
    if (node.alpha) drawing.add(node instanceof RigidSproutMount ? node.vectorDrawing() : node);
  const image = rasterUnitArt(drawing, undefined, density);
  if (!image) return;
  poses.set(id, image);
  poseBytes += image.data.byteLength;
  while (poseBytes > poseBytesLimit) {
    const [oldest, evicted] = poses.entries().next().value!;
    poses.delete(oldest);
    poseBytes -= evicted.data.byteLength;
  }
  return image;
}

/** Only the world uses pictures. Portraits, enlarged art and scenery tints can use the original outlines. */
export class SproutRigRoot extends SceneNode {
  private allowed = false;
  private pending = false;
  private mounts: RigidSproutMount[] = [];
  private density = 0;
  private rig?: SceneNode;
  private rigOnly?: SceneNode[];
  private drawing?: PictureNode;
  private readonly copies = new WeakMap<PictureNode, PictureNode>();

  get canShareDrawing(): boolean {
    return this.allowed && !this.shade && this.density > 0;
  }

  /** Full cycles stay in the smaller texture tier. Larger drawings only cache their held keys. */
  get canShareCycle(): boolean {
    return this.canShareDrawing && this.density <= 6;
  }

  /** Keep the bones together when the whole drawing is displayed: only their holder changes in the native scene. */
  showDrawing(nodes: SceneNode[], key?: string): void {
    if (!this.canShareDrawing) {
      this.drawing = undefined;
      if (this.children !== nodes) this.children = nodes;
      return;
    }
    if (!this.rig) this.rigOnly = [this.rig = new SceneNode()];
    if (this.rig.children !== nodes) this.rig.children = nodes;
    const image = key ? posedDrawing(key, this.density, nodes) : undefined;
    if (!image) {
      this.drawing = undefined;
      this.rig.opacity(255);
      if (this.children !== this.rigOnly) this.children = this.rigOnly!;
      return;
    }
    let copy = this.copies.get(image);
    if (!copy) this.copies.set(image, copy = image.duplicate());
    if (this.drawing === copy) return;
    this.drawing = copy;
    this.rig.opacity(0);
    this.children = [this.rig, copy];
  }
  setMounts(mounts: RigidSproutMount[]): void {
    this.mounts = mounts;
    this.pending = true;
    this.showPictures(this.allowed);
  }
  showPictures(allowed: boolean, density = this.density): void {
    if (this.allowed === allowed && !this.pending && this.density === density) return;
    if (this.rig && this.children[0] === this.rig && (!allowed || this.shade || density !== this.density)) {
      this.rig.opacity(255);
      this.children = this.rig.children;
      this.drawing = undefined;
    }
    this.density = density;
    this.allowed = allowed;
    this.pending = false;
    for (const mount of this.mounts)
      if (!mount.showPicture(allowed && !this.shade)) this.pending = true;
  }
  override shaded(shade?: Shade): this {
    if (this.shade === shade) return this;
    super.shaded(shade);
    this.pending = true;
    this.showPictures(this.allowed);
    return this;
  }
  /** ThorVG can hit a bitmap's transparent corners. Test the pictured bones by their actual rotated texels. */
  covers(region: PickBounds, adapter: WebCanvasAdapter): boolean | undefined {
    if (!this.allowed || this.shade || (!this.drawing && !this.mounts.length)) return;
    const visible = this.rig && this.children[0] === this.rig && !this.drawing ? this.rig.children : this.children;
    return visible.some(mount => {
      if (!mount.alpha) return false;
      const picture = mount instanceof PictureNode ? mount : mount instanceof RigidSproutMount && mount.children[0];
      if (!(picture instanceof PictureNode)) return adapter.intersectsRendered(mount, region);
      const corners = adapter.pictureCorners(picture);
      if (corners?.length !== 4) return false;
      const [o, u, , v] = corners, ux = u.x - o.x, uy = u.y - o.y, vx = v.x - o.x, vy = v.y - o.y;
      const det = ux * vy - uy * vx;
      if (!det) return false;
      const left = Math.max(region.x, Math.floor(o.x + Math.min(0, ux) + Math.min(0, vx))),
        top = Math.max(region.y, Math.floor(o.y + Math.min(0, uy) + Math.min(0, vy))),
        right = Math.min(region.x + region.w, Math.ceil(o.x + Math.max(0, ux) + Math.max(0, vx))),
        bottom = Math.min(region.y + region.h, Math.ceil(o.y + Math.max(0, uy) + Math.max(0, vy)));
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
        const dx = x + .5 - o.x, dy = y + .5 - o.y;
        if (covered(picture, (dx * vy - dy * vx) / det, (ux * dy - uy * dx) / det)) return true;
      }
      return false;
    });
  }
}
