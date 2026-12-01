import { type PaintNode, SceneNode, ShapeNode } from './paint';
import { Rings } from './outline-rings';
import { crowdCard, hasCrowdFrame, prepareCrowdPicture } from './sprout-crowd-picture';

interface Layer {
  rank: number;
  shape: ShapeNode;
  rings: Rings;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Member {
  paint: SceneNode;
  layers: readonly Layer[];
  bounds: Box;
}
const members = new WeakMap<PaintNode, Member>();
const boxes = new WeakMap<ShapeNode, Box & { version: number }>();

/** Only flat crowd cuts carry these layers. Each layer has its paint order and filled outlines. */
export function crowdLayers(paint: SceneNode, layers: readonly Layer[] | null): void {
  if (layers) members.set(paint, { paint, layers, bounds: { x: 0, y: 0, w: 0, h: 0 } });
  else members.delete(paint);
}

function locate(member: Member): boolean {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { shape, rings } of member.layers) {
    if (!rings.used) continue;
    let b = boxes.get(shape);
    if (!b || b.version !== shape.pathVersion) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < rings.used; i += 2) {
        const x = rings.points[i], y = rings.points[i + 1];
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0, version: shape.pathVersion };
      boxes.set(shape, b);
    }
    left = Math.min(left, b.x);
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.w);
    bottom = Math.max(bottom, b.y + b.h);
  }
  if (left === Infinity) return false;
  placeBounds(member, left, top, right - left, bottom - top);
  return true;
}

function placeBounds(member: Member, left: number, top: number, width: number, height: number): void {
  const m = member.paint.matrix, b = member.bounds;
  b.x = m[2] + Math.min(left * m[0], (left + width) * m[0]);
  b.y = m[5] + top * m[4];
  b.w = width * Math.abs(m[0]);
  b.h = height * m[4];
}

interface Source {
  member: Member;
  layer: Layer;
  version: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
}
interface Joined {
  ink: number;
  shape: ShapeNode;
  rings: Rings;
  sources: Source[];
}

/** Nearby, disjoint figures can share one ThorVG path per paint order and colour.
 * The relative transforms keep a marching band's rigid upper bodies intact as the band moves. */
export class SproutBatch extends SceneNode {
  private readonly joined: Joined[];
  constructor(readonly members: readonly Member[], readonly cards = false) {
    super();
    if (cards) {
      this.joined = [];
      if (members.length > 1) this.children = members.map(m => crowdCard(m.paint));
      return;
    }
    const ranks: Joined[][] = [];
    for (const member of members) {
      let previousRank = -1, first = 0;
      for (const layer of member.layers) {
        if (layer.rank !== previousRank) {
          first = 0;
          previousRank = layer.rank;
        }
        const groups = (ranks[layer.rank] ??= []);
        const [r, g, b] = layer.shape.color!;
        const ink = (r << 16) + (g << 8) + b;
        // A coat, helmet and tool can have different makes at the same paint rank.
        // Reuse a colour only after the preceding colour on this particular person.
        let index = groups.findIndex((group, i) => i >= first && group.ink === ink);
        if (index < 0) {
          index = groups.length;
          groups.push({ ink, shape: new ShapeNode().fill(r, g, b), rings: new Rings(), sources: [] });
        }
        groups[index].sources.push({ member, layer, version: -1, x: 0, y: 0, sx: 0, sy: 0 });
        first = index + 1;
      }
    }
    this.joined = ranks.flat();
    this.children = this.joined.map(group => group.shape);
  }
  update(): void {
    if (this.cards) {
      if (this.members.length === 1) {
        const card = crowdCard(this.members[0].paint);
        if (this.children !== card.children) this.children = card.children;
        this.transform(card.matrix);
      } else for (const member of this.members) crowdCard(member.paint);
      return;
    }
    const anchor = this.members[0].paint.matrix;
    const x = anchor[2], y = anchor[5];
    if (this.matrix[2] !== x || this.matrix[5] !== y) this.translate(x, y);
    for (const group of this.joined) {
      let changed = false;
      for (const source of group.sources) {
        const m = source.member.paint.matrix, dx = m[2] - x, dy = m[5] - y;
        if (
          source.version === source.layer.shape.pathVersion &&
          source.sx === m[0] && source.sy === m[4] &&
          Math.abs(dx - source.x) < 0.001 && Math.abs(dy - source.y) < 0.001
        ) continue;
        source.version = source.layer.shape.pathVersion;
        source.sx = m[0];
        source.sy = m[4];
        source.x = dx;
        source.y = dy;
        changed = true;
      }
      if (!changed) continue;
      const out = group.rings.clear();
      for (const { layer, sx, sy, x: dx, y: dy } of group.sources) {
        const r = layer.rings;
        let at = 0;
        for (let i = 0; i < r.count; i++) {
          const end = at + r.sizes[i] * 2;
          while (at < end) {
            out.corner(r.points[at] * sx + dx, r.points[at + 1] * sy + dy);
            at += 2;
          }
          out.close();
        }
      }
      group.shape.outline(out);
    }
  }
}

const retained = new WeakMap<Member, SproutBatch>();
const individual = new WeakMap<Member, SproutBatch>();
/** Each group occupies consecutive painter slots. A gap protects antialiasing and native pixel hit tests. */
export function batchSprouts(order: PaintNode[], zoom: number, crowded = false): PaintNode[] {
  const result: PaintNode[] = [];
  const budget = { left: 12 };
  let run: Member[] = [];
  const flush = () => {
    if (run.length < 3) {
      for (const member of run) result.push(member.paint);
    } else {
      const cards = !crowded && run.length >= 6 && run.every(m => hasCrowdFrame(m.paint));
      let batch = retained.get(run[0]);
      if (!batch || batch.cards !== cards || batch.members.length !== run.length || run.some((m, i) => batch!.members[i] !== m)) {
        batch = new SproutBatch(run, cards);
        retained.set(run[0], batch);
      }
      batch.update();
      result.push(batch);
    }
    run = [];
  };
  const gap = 4 / zoom;
  for (const paint of order) {
    const member = members.get(paint);
    if (!member || paint.alpha !== 255 || member.paint.shade) {
      if (run.length) flush();
      result.push(paint);
      continue;
    }
    // Each picture has its own painter slot. Overlapping fighters can cross without rebuilding one another's art.
    const picture = crowded ? prepareCrowdPicture(member.paint, budget) : undefined;
    if (picture) {
      if (run.length) flush();
      placeBounds(member, picture.matrix[2], picture.matrix[5], picture.displayWidth!, picture.displayHeight!);
      let card = individual.get(member);
      if (!card) {
        card = new SproutBatch([member], true);
        individual.set(member, card);
      }
      card.update();
      result.push(card);
      continue;
    }
    if (!locate(member)) {
      if (run.length) flush();
      result.push(paint);
      continue;
    }
    const b = member.bounds;
    if (run.length >= 16 || run.some(({ bounds: a }) =>
      b.x <= a.x + a.w + gap && a.x <= b.x + b.w + gap &&
      b.y <= a.y + a.h + gap && a.y <= b.y + b.h + gap)) flush();
    run.push(member);
  }
  if (run.length) flush();
  return result;
}
