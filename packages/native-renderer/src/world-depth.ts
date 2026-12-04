import { Footprint, distance, project, unproject, type Point } from '../../engine/src/geometry';
import { f32, clamp } from '../../engine/src/numeric';
import { Giant, Volcano } from '../../engine/src/world-types';
import { WorldMap } from '../../engine/src/world-map';
import { Town } from '../../engine/src/town';
import type { Building } from '../../engine/src/town-models';
import { structureSpec } from '../../engine/src/building-catalog';
import { SceneNode, type PaintNode, type Rgb, type Shade } from './paint';
import { struckShade } from './hit-response';
import type { WorldRendererState } from './world-renderer-state';
import { mistRules, mistTones, type MistField } from './mist-bands';
import { beyondShade, beyondStep } from './land-beyond';
import { Rect } from '../../native-ui/src/types';
import { batchScenery } from './scenery-batches';
import { batchSprouts, SproutBatch } from './sprout-batches';
import { crowdSize, sproutViewCut } from './sprout-appearance';

export interface GroundBaseline {
  left: Point;
  right: Point;
}
interface DepthItem {
  paint: PaintNode;
  centerY: number;
  /** A previously cached entry no longer describes the registered paint. */
  superseded?: boolean;
  baseline: GroundBaseline;
  key: string;
  bounds?: Rect;
  /** The box used for culling: `bounds`, or a generous one round the baseline. */
  box?: Rect;
  /** The tiles under the middle and the two ends of the baseline: where it stands in the mist. */
  feet?: Point[];
  /**
   * The redraw of the mist this was last told from, whether the bank hides it, and how deep in the mist it is
   * drawn: steps of the tint and of the bank's dark under its foot, and of how far it has sunk into the dark.
   */
  mistAt?: number;
  hidden?: boolean;
  veil?: number;
  bank?: number;
  sunk?: number;
  /** The starting point the dim of the land beyond was told from, and its steps under the foot. */
  beyondOf?: Point | null;
  beyond?: number;
}
const depthItems = new WeakMap<PaintNode, DepthItem>();

/** The left-to-right tile diagonal is the building's ground baseline, independent of roof height. */
export function footprintBaseline(footprint: Footprint): GroundBaseline {
  const corners = footprint.corners().map((p) => project(p.x, p.y));
  const diagonals = [
    [corners[0], corners[2]],
    [corners[1], corners[3]],
  ];
  diagonals.sort(
    (a, b) =>
      Math.abs((a[1].y - a[0].y) / (a[1].x - a[0].x || 1e-9)) -
      Math.abs((b[1].y - b[0].y) / (b[1].x - b[0].x || 1e-9)),
  );
  const [a, b] = diagonals[0];
  return a.x <= b.x ? { left: a, right: b } : { left: b, right: a };
}
export function groundBaseline(at: Point): GroundBaseline {
  const foot = project(at.x, at.y);
  return { left: foot, right: foot };
}
export function registerDepth(paint: PaintNode, at: Point | Footprint, key: string, bounds?: Rect): void {
  const baseline = at instanceof Footprint ? footprintBaseline(at) : groundBaseline(at),
    old = depthItems.get(paint);
  if (
    old &&
    old.key === key &&
    old.baseline.left.x === baseline.left.x &&
    old.baseline.left.y === baseline.left.y &&
    old.baseline.right.x === baseline.right.x &&
    old.baseline.right.y === baseline.right.y &&
    old.bounds?.x === bounds?.x &&
    old.bounds?.y === bounds?.y &&
    old.bounds?.w === bounds?.w &&
    old.bounds?.h === bounds?.h
  )
    return;
  if (old) old.superseded = true;
  depthItems.set(paint, { paint, baseline, key, bounds, centerY: (baseline.left.y + baseline.right.y) / 2 });
}
export const baselineDepthAt = (line: GroundBaseline, x: number): number => {
  const width = line.right.x - line.left.x;
  return width ? line.left.y + ((line.right.y - line.left.y) * (x - line.left.x)) / width : line.left.y;
};
/** Compare the overlapping ground baselines, not animated body bounds or creation order. */
export function compareBaselines(a: GroundBaseline, b: GroundBaseline): number {
  const left = Math.max(a.left.x, b.left.x),
    right = Math.min(a.right.x, b.right.x);
  if (left <= right) return baselineDepthAt(a, (left + right) / 2) - baselineDepthAt(b, (left + right) / 2);
  return (a.left.y + a.right.y - b.left.y - b.right.y) / 2;
}
const centerOrder = (a: DepthItem, b: DepthItem) =>
  a.centerY - b.centerY ||
  (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
const orderCache = new WeakMap<WorldRendererState, { entries: DepthItem[]; order: PaintNode[] }>();
/** Horizontal baselines already agree with the center sort. Only a tilted footprint can reverse a pair. */
function followsCenterOrder(entries: readonly DepthItem[]): boolean {
  let tilted = 0;
  for (let i = 0; i < entries.length; i++) {
    const item = entries[i],
      line = item.baseline;
    if (i && centerOrder(entries[i - 1], item) === 0) return false;
    if (line.left.y === line.right.y) continue;
    // For a settlement with many tilted buildings, the spatial sweep is cheaper.
    if (++tilted > 4) return false;
    for (let j = 0; j < entries.length; j++) {
      const other = entries[j].baseline;
      if (line.right.x < other.left.x || other.right.x < line.left.x) continue;
      const delta = compareBaselines(line, other) || centerOrder(item, entries[j]);
      if ((j < i && delta < 0) || (j > i && delta > 0)) return false;
    }
  }
  return true;
}
function orderedPaints(items: readonly DepthItem[]): PaintNode[] {
  const entries = [...items].sort(centerOrder),
    count = entries.length;
  if (followsCenterOrder(entries)) return entries.map((item) => item.paint);
  const boxes = entries.map(
    (item) =>
      item.bounds ??
      new Rect(
        item.baseline.left.x - 28,
        Math.min(item.baseline.left.y, item.baseline.right.y) -
          (item.baseline.left.x === item.baseline.right.x ? 72 : 600),
        item.baseline.right.x - item.baseline.left.x + 56,
        Math.abs(item.baseline.right.y - item.baseline.left.y) +
          (item.baseline.left.x === item.baseline.right.x ? 88 : 640),
      ),
  );
  const edges: number[][] = Array.from({ length: count }, () => []),
    incoming = new Uint32Array(count);
  const sweep = entries.map((_, i) => i).sort((a, b) => boxes[a].x - boxes[b].x),
    active: number[] = [];
  for (const i of sweep) {
    const box = boxes[i];
    for (let a = active.length - 1; a >= 0; a--)
      if (boxes[active[a]].x + boxes[active[a]].w < box.x) active.splice(a, 1);
    for (const j of active) {
      const other = boxes[j];
      if (box.y > other.y + other.h || other.y > box.y + box.h) continue;
      const delta =
        compareBaselines(entries[i].baseline, entries[j].baseline) || centerOrder(entries[i], entries[j]);
      const before = delta < 0 ? i : j,
        after = delta < 0 ? j : i;
      edges[before].push(after);
      incoming[after]++;
    }
    active.push(i);
  }
  // Overlapping footprints are disallowed by the simulation. For unusual imported artwork
  // with cyclic overlap, break ties consistently instead of depending on Array.sort's probes.
  const ready: number[] = [],
    used = new Uint8Array(count),
    result: PaintNode[] = [];
  const enqueue = (id: number) => {
    let low = 0,
      high = ready.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (ready[mid] < id) low = mid + 1;
      else high = mid;
    }
    ready.splice(low, 0, id);
  };
  for (let i = 0; i < count; i++) if (!incoming[i]) enqueue(i);
  while (result.length < count) {
    let id = ready.shift();
    if (id === undefined) {
      id = used.findIndex((value) => !value);
    }
    if (used[id]) continue;
    used[id] = 1;
    result.push(entries[id].paint);
    for (const next of edges[id]) if (incoming[next] && --incoming[next] === 0 && !used[next]) enqueue(next);
  }
  return result;
}

/** Rows are geometry caches only. All visible objects share one retained painter order. */
/** The part of the world the camera shows, with a margin for what is about to enter. */
export function viewRect(s: WorldRendererState): Rect {
  const margin = 64 / s.view.zoom;
  return new Rect(
    s.view.x - s.viewWidth / s.view.zoom / 2 - margin,
    s.view.y - s.viewHeight / s.view.zoom / 2 - margin,
    (s.viewWidth + 128) / s.view.zoom,
    (s.viewHeight + 128) / s.view.zoom,
  );
}
/** A generous box round whatever stands on a baseline: a figure with its tool, or a building. */
function standingBox(baseline: GroundBaseline): Rect {
  const wide = baseline.right.x - baseline.left.x,
    tall = wide > 1 ? 300 : 150,
    top = Math.min(baseline.left.y, baseline.right.y) - tall;
  return new Rect(
    baseline.left.x - 72,
    top,
    wide + 144,
    Math.max(baseline.left.y, baseline.right.y) + 48 - top,
  );
}
/** Whether someone standing at a tile could show anywhere on screen; true until a camera is set. */
export function standsInView(s: WorldRendererState, view: Rect, at: Point): boolean {
  if (s.viewWidth <= 0 || s.viewHeight <= 0) return true;
  const overlap = standingBox(groundBaseline(at)).intersect(view);
  return overlap.w > 0 && overlap.h > 0;
}
/** Culls a figure by where it is drawn, not by its depth baseline (a doorway's, mid-crossing). */
export function cullAround(paint: PaintNode, at: Point, reach?: Reach): void {
  const item = depthItems.get(paint);
  if (item) item.box = reach ? reachBox(at, reach) : standingBox(groundBaseline(at));
}
/** How far a unit's drawing can reach round its foot, in world pixels: sideways, up and down. */
export interface Reach {
  half: number;
  above: number;
  below: number;
}
/** The world box a unit standing at a tile can be drawn in. */
export function reachBox(at: Point, reach: Reach): Rect {
  const foot = project(at.x, at.y);
  return new Rect(foot.x - reach.half, foot.y - reach.above, 2 * reach.half, reach.above + reach.below);
}
/** Whether a unit standing at a tile could show anywhere in the view; true until a camera is set. */
export function reachesView(s: WorldRendererState, view: Rect, at: Point, reach: Reach): boolean {
  if (s.viewWidth <= 0 || s.viewHeight <= 0) return true;
  const foot = project(at.x, at.y);
  return (
    foot.x + reach.half > view.x &&
    foot.x - reach.half < view.x + view.w &&
    foot.y + reach.below > view.y &&
    foot.y - reach.above < view.y + view.h
  );
}
/** The depth key a paint was registered with, if any. */
export const depthKeyOf = (paint: PaintNode): string | undefined => depthItems.get(paint)?.key;
const evenShades = new Map<string, Shade>(),
  blendedTones = new Map<string, Rgb>();
/**
 * The mist on a thing whose foot stands `veil` steps deep in the tint and `bank` steps into the bank's dark, and
 * that has sunk `sunk` steps into the dark. It stands in the mist up to its knees: at its foot as dark as the
 * ground there, and above the mist's height (`rise`) keeping 70% of the tint. The dark climbs it as it sinks,
 * slowly at first: it reaches the black edge still dim and fades out past it, all but black when it is taken
 * away (`mistRules.gone`), so nothing seems to unload. Its tone is the bank's black as much as the bank makes the
 * ground's, so the darkest of it matches the black exactly. Without a rise (a Lottie building, a thing turned in
 * its own coordinates) it is laid on evenly, half way between.
 */
function mistShade(
  veil: number,
  bank: number,
  sunk: number,
  rise?: { foot: number; height: number },
  whole = false,
): Shade | undefined {
  if (!veil && !bank) return undefined;
  const v = veil / mistRules.steps,
    d = bank / mistRules.steps,
    u = sunk / mistRules.steps,
    tint = (mistTones.memory / 255) * v,
    top = 1 - (1 - mistRules.above * tint) * (1 - u * u),
    strength = Math.round(255 * Math.min(1, Math.max(d + tint, top))),
    upper = Math.round(255 * top),
    tone = !bank ? mistTones.veil : !veil ? mistTones.bank : blendedTone(d, tint);
  if (rise) return { tone, strength, rise: { foot: rise.foot, height: rise.height, top: upper } };
  const key = `${veil}:${bank}:${sunk}:${whole}`;
  let even = evenShades.get(key);
  if (!even) evenShades.set(key, (even = { tone, strength: (strength + upper) / 2, whole }));
  return even;
}
/** The bank's black and the tint's tone, mixed as much as each darkens the ground. */
function blendedTone(dark: number, tint: number): Rgb {
  const key = `${dark}:${tint}`;
  let tone = blendedTones.get(key);
  if (!tone) {
    const mix = (c: number) => Math.round((mistTones.bank[c] * dark + mistTones.veil[c] * tint) / (dark + tint));
    tone = [mix(0), mix(1), mix(2)];
    blendedTones.set(key, tone);
  }
  return tone;
}
/**
 * How far a thing whose foot stands on `ground` has sunk into the dark, from none to all: most of the way as the
 * bank blackens its ground, the rest over the tiles past the rim of sight (`mistRules.beyond`).
 */
const sunkIn = (ground: { dark: number; beyond: number }): number =>
  Math.min(1, 0.8 * ground.dark + 0.2 * Math.min(1, Math.max(0, ground.beyond / mistRules.beyond)));
/**
 * Tells a thing from the ground it stands on: plain in sight, standing in the mist at the edge of sight, sinking
 * into the dark with its ground and a little past it, and taken away only once it has all but sunk. It is told
 * by its foot, so a tree in sight keeps its top against the mist behind it. A landmark is too wide for one foot:
 * it is taken away only when all of its baseline has sunk.
 */
function standInMist(s: WorldRendererState, item: DepthItem, mist: MistField): void {
  if (!item.feet) {
    const { left, right } = item.baseline;
    item.feet = [unproject((left.x + right.x) / 2, (left.y + right.y) / 2)];
    if (item.key.startsWith('landmark:')) item.feet.push(unproject(left.x, left.y), unproject(right.x, right.y));
  }
  const foot = item.feet[0];
  // Beyond the fields all is unknown. A landmark is told by the foot of it that has sunk the least.
  let ground = mist.under(foot.x, foot.y),
    least = ground ? sunkIn(ground) : 1;
  for (let i = 1; i < item.feet.length; i++) {
    const edge = mist.under(item.feet[i].x, item.feet[i].y),
      sunk = edge ? sunkIn(edge) : 1;
    if (edge && sunk < least) [ground, least] = [edge, sunk];
  }

  const tick = s.mistTick,
    hidden = !ground || least >= mistRules.gone,
    under = hidden || !ground ? { veil: 0, dark: 0, beyond: 0 } : ground,
    // What comes into view, or out of the bank, is at once as the land round it; the rest moves a few steps
    // a redraw toward the ground under its foot, so the flow of the mist never flickers on it.
    sudden = s.reducedMotion || item.hidden !== false || item.mistAt !== tick - 1,
    toward = (from: number | undefined, to: number): number => {
      const at = from ?? 0,
        gap = to - at;
      return sudden || !gap ? to : at + Math.sign(gap) * Math.max(1, Math.round(Math.abs(gap) / 2));
    };
  item.mistAt = tick;
  item.hidden = hidden;
  shadeItem(
    item,
    toward(item.veil, Math.round(under.veil * mistRules.steps)),
    toward(item.bank, Math.round(under.dark * mistRules.steps)),
    toward(item.sunk, hidden ? 0 : Math.round(sunkIn(under) * mistRules.steps)),
  );

}
/**
 * What stands on the land beyond the play area is as dim as the ground under its foot (`land-beyond.ts`), told once
 * for each place it is registered at; a landmark by the foot of it nearest the play area.
 */
function standBeyond(s: WorldRendererState, item: DepthItem): void {
  const paint = item.paint;
  if (!(paint instanceof SceneNode)) return;
  if (item.beyondOf !== s.beyondCamp) {
    item.beyondOf = s.beyondCamp;
    item.beyond = 0;
    if (s.beyondCamp && s.beyondMap) {
      const { left, right } = item.baseline,
        feet = [unproject((left.x + right.x) / 2, (left.y + right.y) / 2)];
      if (item.key.startsWith('landmark:')) feet.push(unproject(left.x, left.y), unproject(right.x, right.y));
      item.beyond = Math.min(...feet.map((foot) => beyondStep(s.beyondMap!, s.beyondCamp!, foot)));
    }
  }
  const shade = struckShade.get(paint) ?? beyondShade(item.beyond ?? 0);
  if (paint.shade !== shade) paint.shaded(shade);
}
function shadeItem(item: DepthItem, veil: number, bank: number, sunk = 0): void {
  const paint = item.paint;
  if (!(paint instanceof SceneNode)) {
    item.veil = veil;
    item.bank = bank;
    item.sunk = sunk;
    return;
  }
  // The mist's height is told in the thing's own coordinates. A building is a Lottie picture: its colours are not
  // ours to change one by one, so it takes the mist evenly, as does a thing turned or tipped.
  const m = paint.matrix,
    risen = !item.key.startsWith('building:') && m[3] === 0 && m[4] > 0,
    foot = risen ? Math.round(((item.centerY - m[5]) / m[4]) * 2) / 2 : 0;
  if (
    item.veil === veil &&
    item.bank === bank &&
    item.sunk === sunk &&
    (!paint.shade?.rise || paint.shade.rise.foot === foot)
  )
    return;
  item.veil = veil;
  item.bank = bank;
  item.sunk = sunk;
  paint.shaded(
    mistShade(
      veil,
      bank,
      sunk,
      risen ? { foot, height: mistRules.layer / m[4] } : undefined,
      item.key.startsWith('building:'),
    ),
  );
}
function rowItem(paint: PaintNode, row: number, category: number, order: number): DepthItem {
  let item = depthItems.get(paint);
  if (!item) {
    const y = (row + 1) * 16;
    item = {
      paint,
      baseline: { left: { x: -1e8, y }, right: { x: 1e8, y } },
      centerY: y,
      key: `row:${row}:${category}:${order}`,
    };
    depthItems.set(paint, item);
  }
  return item;
}
const treeItems = new WeakMap<SceneNode, { source: DepthItem[]; order: DepthItem[] }>();
/** Tree rows keep their depth order while the viewport and the mist move past them. */
function treeOrder(row: SceneNode, index: number): DepthItem[] {
  const cached = treeItems.get(row),
    children = row.children;
  if (
    cached &&
    cached.source.length === children.length &&
    cached.source.every((item, i) => !item.superseded && item.paint === children[i])
  )
    return cached.order;
  const source = children.map((paint, i) => rowItem(paint, index, 2, i)),
    order = source.slice().sort(centerOrder);
  treeItems.set(row, { source, order });
  return order;
}
export function sortWorldObjects(s: WorldRendererState): void {
  const visible = viewRect(s),
    right = Math.fround(visible.x + visible.w),
    bottom = Math.fround(visible.y + visible.h),
    // Mist only exists once vision has run; the editors and scene views show everything.
    mist = !s.editorView && s.fogged && !s.mistLifted ? s.mistField : null,
    // Without a camera nothing is known to be off screen; only registered bounds are trusted.
    framed = s.viewWidth > 0 && s.viewHeight > 0;
  const entries: DepthItem[] = [];
  const collect = (item: DepthItem, category: number) => {
    // Switched off (a figure out of sight, a spent effect): nothing to draw or to keep in step.
    if (!item.paint.alpha) return;
    // Landmarks tower over any box: one stays in unless it was registered with the box it is drawn in.
    if (item.bounds || !item.key.startsWith('landmark:')) {
      const box = (item.box ??= item.bounds ?? standingBox(item.baseline));
      if (item.bounds || framed) {
        if (
          Math.min(Math.fround(box.x + box.w), right) <= Math.max(box.x, visible.x) ||
          Math.min(Math.fround(box.y + box.h), bottom) <= Math.max(box.y, visible.y)
        )
          return;
      }
    }
    // Figures and effects are shown by sight itself; everything else by the ground it stands on.
    if (mist && category !== 3) {
      if (item.mistAt !== s.mistTick) standInMist(s, item, mist);
      if (item.hidden) return;
    } else {
      if (item.veil || item.bank || item.hidden) {
        item.hidden = false;
        item.mistAt = undefined;
        shadeItem(item, 0, 0);
      }
      standBeyond(s, item);
    }
    entries.push(item);
  };
  for (const [category, rows] of [s.rowBuildings, s.rowLamps, s.rowTrees, s.rows].entries()) {
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      if (!row.alpha || !row.children.length) continue;
      if (category === 2) {
        for (const item of treeOrder(row, index)) collect(item, category);
      } else {
        for (let i = 0; i < row.children.length; i++)
          collect(rowItem(row.children[i], index, category, i), category);
      }
    }
  }
  const cached = orderCache.get(s),
    unchanged =
      cached &&
      cached.entries.length === entries.length &&
      entries.every((item, i) => item === cached.entries[i]);
  const order = unchanged ? cached.order : orderedPaints(entries);
  if (!unchanged) orderCache.set(s, { entries, order });
  const scenery = mist ? batchScenery(order, s.view.zoom) : order;
  const next = s.sprouts.size >= 3 && sproutViewCut(s.view.zoom, s.sprouts.size) === 'crowd'
    ? batchSprouts(scenery, s.view.zoom, s.sprouts.size > crowdSize)
    : scenery;
  if (
    !s.objects.bands ||
    next.length !== s.objects.children.length ||
    next.some((paint, i) => s.objects.children[i] !== paint)
  ) {
    s.objects.children = next;
    s.objects.bands = depthBands(s, next);
    s.objects.version++;
  }
}
/**
 * Preferred seams in painter order. The adapter can slide a seam to preserve existing native paints
 * as its neighbours move or the camera reveals more ground.
 */
function depthBands(s: WorldRendererState, order: readonly PaintNode[]): { count: number; of: number[] } {
  const figures = s.sprouts.size + s.beasts.size;
  if (figures > 120) {
    // Give each visible paint a seam in a melee, within a limit set by the size of the crowd.
    // Keeping the next paint in its own scene lets a crossing figure leave without detaching it.
    const count = Math.max(1, Math.min(order.length, figures * 2));
    return { count, of: order.map((_, i) => Math.floor(i * count / order.length)) };
  }
  // Anchor sparse scenery bands to world depth while the camera moves.
  const depth = 32;
  const last = Math.ceil(((s.rows.length + 2) * 16) / depth);
  const of = new Array<number>(order.length);
  let first: number | undefined, band = 0;
  for (let i = 0; i < order.length; i++) {
    const paint = order[i];
    const item = depthItems.get(paint instanceof SproutBatch ? paint.members[0].paint : paint);
    if (item) {
      const at = Math.max(0, Math.min(last, Math.floor(item.centerY / depth)));
      first ??= Math.floor(at / 32) * 32;
      band = Math.max(band, at - first);
    }
    of[i] = band;
  }
  return { count: band + 1, of };
}
export const giantFootprint = (g: Giant): Footprint => new Footprint(g.center(), f32(Giant.size / 2), 0);
export const volcanoFootprint = (v: Volcano): Footprint =>
  new Footprint(v.center(), f32(Volcano.size / 2), 0);
export function rowOf(value: Footprint | Point, rows: number): number {
  if (value instanceof Footprint) {
    let front = -1e9;
    for (const p of value.corners()) front = Math.max(front, f32(p.x + p.y));
    return clamp(f32(Math.floor(f32(front + f32(0.01))) - 2), 0, f32(rows - 1));
  }
  return clamp(f32(Math.floor(f32(value.x + value.y)) - 1), 0, f32(rows - 1));
}
export function drawRow(map: WorldMap, footprint: Footprint, rows: number): number {
  let row = rowOf(footprint, rows),
    low = 1e9,
    high = -1e9;
  for (const p of footprint.corners()) {
    low = Math.min(low, f32(p.x - p.y));
    high = Math.max(high, f32(p.x - p.y));
  }
  const u = f32(footprint.center.x - footprint.center.y),
    s = f32(footprint.center.x + footprint.center.y),
    before = (stone: Footprint, half: number) => {
      const column = f32(stone.center.x - stone.center.y);
      if (high <= f32(column - half) || low >= f32(column + half)) return;
      const front = f32(
        f32(f32(stone.center.x + stone.center.y) + half) - Math.min(Math.abs(f32(u - column)), half),
      );
      if (s > front) row = Math.max(row, rowOf(stone, rows));
    };
  const giant = map.giant(),
    volcano = map.volcano();
  if (giant) before(giantFootprint(giant), Giant.size);
  if (volcano) before(volcanoFootprint(volcano), Volcano.size);
  return row;
}

interface StandingFootprint {
  center: Point;
  reach: number;
  row: number;
  corners: readonly Point[];
}
interface StandingColumns {
  map: WorldMap;
  buildings: readonly Building[];
  count: number;
  revision: bigint;
  rows: number;
  giant: Giant | null;
  volcano: Volcano | null;
  columns: Map<number, StandingFootprint[]>;
}
const standingColumns = new WeakMap<Town, StandingColumns>();
const columnWidth = 8;
const emptyColumn: readonly StandingFootprint[] = [];

/** Footprints only affect a figure in their projected columns. Prepare their corners and rows once per layout. */
function standingFootprints(town: Town, rows: number, column: number): readonly StandingFootprint[] {
  const map = town.map(), buildings = town.buildings(), giant = map.giant(), volcano = map.volcano();
  if (!buildings.length && !giant && !volcano) {
    standingColumns.delete(town);
    return emptyColumn;
  }
  const revision = town.objectRevision(), cached = standingColumns.get(town);
  if (cached && cached.map === map && cached.buildings === buildings && cached.count === buildings.length &&
      cached.revision === revision && cached.rows === rows && cached.giant === giant && cached.volcano === volcano)
    return cached.columns.get(column) ?? emptyColumn;

  const columns = new Map<number, StandingFootprint[]>();
  const add = (footprint: Footprint, size: number) => {
    const corners = footprint.corners().map((p) => ({ x: f32(p.x - p.y), y: f32(p.x + p.y) }));
    const first = Math.floor(Math.min(...corners.map((p) => p.x)) / columnWidth),
      last = Math.floor(Math.max(...corners.map((p) => p.x)) / columnWidth);
    if (!Number.isFinite(first + last)) return;
    const entry = { center: footprint.center, reach: f32(size + f32(1.5)), row: drawRow(map, footprint, rows), corners };
    for (let i = first; i <= last; i++) {
      let list = columns.get(i);
      if (!list) columns.set(i, (list = []));
      list.push(entry);
    }
  };
  for (const building of buildings) add(building.footprint(), structureSpec(building.kind).size);
  if (giant) add(giantFootprint(giant), Giant.size);
  if (volcano) add(volcanoFootprint(volcano), Volcano.size);
  standingColumns.set(town, { map, buildings, count: buildings.length, revision, rows, giant, volcano, columns });
  return columns.get(column) ?? emptyColumn;
}

export function standingRow(town: Town, p: Point, rows: number): number {
  let row = rowOf(p, rows),
    atLeast = -1,
    atMost = rows,
    nearestFront = 1e9,
    nearestBehind = 1e9;
  const u = f32(p.x - p.y),
    s = f32(p.x + p.y);
  for (const item of standingFootprints(town, rows, Math.floor(u / columnWidth))) {
    const gap = distance(item.center, p);
    if (gap > item.reach) continue;
    const { corners, row: own } = item;
    let front = -1e9,
      back = 1e9;
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i],
        b = corners[(i + 1) % corners.length],
        ua = a.x,
        ub = b.x;
      if (u < Math.min(ua, ub) || u > Math.max(ua, ub) || ua === ub) continue;
      const t = f32(f32(u - ua) / f32(ub - ua)),
        edge = f32(a.y + f32(f32(b.y - a.y) * t));
      front = Math.max(front, edge);
      back = Math.min(back, edge);
    }
    if (front < back) continue;
    if (s >= f32(front - f32(0.02))) {
      atLeast = Math.max(atLeast, own);
      nearestFront = Math.min(nearestFront, gap);
    } else if (s > f32(back - f32(1.5))) {
      atMost = Math.min(atMost, f32(own - 1));
      nearestBehind = Math.min(nearestBehind, gap);
    }
  }
  if (atLeast <= atMost) row = clamp(row, Math.max(atLeast, 0), Math.min(atMost, f32(rows - 1)));
  else row = nearestFront <= nearestBehind ? atLeast : atMost;
  return clamp(row, 0, f32(rows - 1));
}
