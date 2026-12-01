// A building that has finished rising is drawn from a still of its last frame instead of the whole rise animation.
// The rise keeps a group for every depth slot it ever needs while the walls go up, each with its keyframed paths, a
// two-stop gradient of one tone and a stroke; once it stands most of those slots hold an empty path, yet ThorVG still
// prepares every one of them whenever the view moves. The still has the same canvas, origin and frame count, so it
// lies exactly where the rise lay, and holds only what the last frame draws: the faces' paths, a flat fill where the
// gradient is one tone, and a stroke only where one shows.
import { f32 } from '../../engine/src/numeric';
import { AnimationNode, PictureNode } from './paint';
import type { BuildingPictures } from './building-pictures';
import type { Visual } from './world-renderer-state';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };
interface Key {
  t: number;
  s: Json;
  h?: number;
}

/** A property's value at `frame`: held keys hold, others are eased linearly, as the rise writes them. */
function valueAt(prop: Obj, frame: number): Json {
  if (!prop.a) return prop.k;
  const keys = prop.k as unknown as Key[];
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].t <= frame) i++;
  const key = keys[i],
    next = keys[i + 1];
  if (frame <= key.t || !next || key.h) return frame < key.t ? keys[0].s : key.s;
  const k = (frame - key.t) / (next.t - key.t),
    a = key.s as number[],
    b = next.s as number[];
  return a.map((v, j) => v + (b[j] - v) * k);
}
const still = (k: Json): Obj => ({ a: 0, k });
/** A keyframed path's value is wrapped in a list of one. */
const pathAt = (prop: Obj, frame: number): Obj => {
  const v = valueAt(prop, frame);
  return (Array.isArray(v) ? v[0] : v) as Obj;
};
const number = (v: Json): number => (Array.isArray(v) ? (v[0] as number) : (v as number));

/** The rise animation `json` as it stands at `frame`, as a Lottie with nothing keyframed and nothing that draws nothing. */
export function settledBuilding(json: string, frame: number): string {
  const document = JSON.parse(json) as Obj;
  for (const layer of document.layers as Obj[]) {
    const ks = layer.ks as Obj;
    for (const name of Object.keys(ks)) ks[name] = still(valueAt(ks[name] as Obj, frame));
    layer.shapes = mergeAlike((layer.shapes as Obj[]).map((group) => settleGroup(group, frame)).filter((g): g is Obj => g !== null));
  }
  return JSON.stringify(document);
}

/** How a group paints: its fill, stroke and transform, without its paths. */
const paintOf = (group: Obj): string =>
  JSON.stringify((group.it as Obj[]).filter((item) => item.ty !== 'sh' && item.ty !== 'el'));
/** Its paths turned one way, so outlines that overlap in one group fill as one under the non-zero rule. */
function turned(path: Obj): Obj {
  const shape = (path.ks as Obj).k as Obj,
    v = shape.v as number[][];
  let area = 0;
  for (let i = 0; i < v.length; i++) {
    const a = v[i],
      b = v[(i + 1) % v.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (!shape.c || area >= 0) return path;
  return { ty: 'sh', ks: still({ ...shape, v: [...v].reverse(), i: [...(shape.o as Json[])].reverse(), o: [...(shape.i as Json[])].reverse() }) };
}
/**
 * Neighbouring groups that paint alike become one: one tone and one depth of the picture, painted in one pass. Only
 * flat paths are joined (an ellipse keeps its group), each turned the same way, so where two faces overlap they fill
 * as one; groups next to each other in the painter's order only, so nothing between them is covered differently.
 */
function mergeAlike(groups: Obj[]): Obj[] {
  const out: Obj[] = [];
  let last: { group: Obj; paint: string } | null = null;
  for (const group of groups) {
    const items = group.it as Obj[],
      flat = items.every((item) => item.ty !== 'el'),
      paint = paintOf(group);
    if (flat && last && last.paint === paint) {
      const paths = items.filter((item) => item.ty === 'sh').map(turned),
        into = last.group.it as Obj[],
        at = into.findIndex((item) => item.ty !== 'sh');
      into.splice(at, 0, ...paths);
      continue;
    }
    if (flat) group.it = [...items.filter((item) => item.ty === 'sh').map(turned), ...items.filter((item) => item.ty !== 'sh')];
    out.push(group);
    last = flat ? { group, paint } : null;
  }
  return out;
}

function settleGroup(group: Obj, frame: number): Obj | null {
  const items = group.it as Obj[],
    paths: Obj[] = [],
    ellipses: Obj[] = [];
  let fill: Obj | null = null,
    stroke: Obj | null = null,
    transform: Obj | null = null;
  for (const item of items) {
    if (item.ty === 'sh') {
      const path = pathAt(item.ks as Obj, frame);
      // A lone point draws nothing, filled or stroked.
      if ((path.v as Json[]).length >= 2) paths.push({ ty: 'sh', ks: still(path) });
    } else if (item.ty === 'el') ellipses.push({ ty: 'el', p: still(valueAt(item.p as Obj, frame)), s: still(valueAt(item.s as Obj, frame)) });
    else if (item.ty === 'gf') {
      const g = item.g as Obj,
        count = g.p as number,
        stops = valueAt(g.k as Obj, frame) as number[],
        opacity = number(valueAt(item.o as Obj, frame));
      if (opacity <= 0) continue;
      const tone = (i: number) => stops.slice(i * 4 + 1, i * 4 + 4).join(',');
      let flat = stops.length === count * 4;
      for (let i = 1; flat && i < count; i++) flat = tone(i) === tone(0);
      fill = flat
        ? { ty: 'fl', c: still([...stops.slice(1, 4), 1]), o: still(opacity), r: item.r ?? 1 }
        : { ...item, g: { p: count, k: still(stops) }, s: still(valueAt(item.s as Obj, frame)), e: still(valueAt(item.e as Obj, frame)), o: still(opacity) };
    } else if (item.ty === 'fl') {
      const opacity = number(valueAt(item.o as Obj, frame));
      if (opacity > 0) fill = { ...item, c: still(valueAt(item.c as Obj, frame)), o: still(opacity) };
    } else if (item.ty === 'st') {
      const opacity = number(valueAt(item.o as Obj, frame)),
        width = number(valueAt(item.w as Obj, frame));
      if (opacity > 0 && width > 0) stroke = { ...item, c: still(valueAt(item.c as Obj, frame)), o: still(opacity), w: still(width) };
    } else if (item.ty === 'tr') {
      transform = { ty: 'tr' };
      for (const name of Object.keys(item)) if (name !== 'ty') transform[name] = still(valueAt(item[name] as Obj, frame));
    } else return group;
  }
  if (transform && number((transform.o as Obj).k) <= 0) return null;
  // A fill needs a closed outline of some area to show; a stroke needs a path or an ellipse.
  const closed = paths.some((p) => (p.ks as Obj).k && ((p.ks as Obj).k as Obj).c && (((p.ks as Obj).k as Obj).v as Json[]).length >= 3);
  if (fill && !closed && !ellipses.length) fill = null;
  if (!fill && !stroke) return null;
  if (!paths.length && !ellipses.length) return null;
  const it: Obj[] = [...paths, ...ellipses];
  if (fill) it.push(fill);
  if (stroke) it.push(stroke);
  if (transform) it.push(transform);
  return { ty: 'gr', nm: group.nm, it };
}

/** Stills made lately, by the rise they were made from: a settlement has many buildings of a few looks. */
const stills = new Map<string, string>(),
  stillsKept = 24;
function stillOf(json: string, frame: number): string {
  let made = stills.get(json);
  if (made === undefined) {
    made = settledBuilding(json, frame);
    stills.set(json, made);
    if (stills.size > stillsKept) stills.delete(stills.keys().next().value!);
  }
  return made;
}
/**
 * Shows the still of a building's last frame while `standing`, and its rise otherwise (going up, being taken down),
 * in the scene it is drawn in and the list it is picked by.
 */
export function showStanding(item: Visual, standing: boolean, cache?: Pick<BuildingPictures, 'get'>, pixels = 0): void {
  if (!item.holder) return;
  const shown = item.picture, last = f32(item.layout.frames - 1);
  let want: AnimationNode | PictureNode = item.rise;
  if (standing) {
    if (shown instanceof PictureNode && pixels > 0 && pixels <= shown.width / shown.displayWidth!) return;
    want = item.settled ??= new AnimationNode(stillOf(item.rise.json, last)).transform(item.rise.matrix);
    const cached = cache?.get(want.json, item.layout.width, item.layout.height, pixels);
    if (cached) want = cached.source.duplicate().transform(item.rise.matrix);
  }
  if (want === shown) return;
  if (want === item.rise) want.frame(Math.min(item.frame, last));
  item.holder.children = item.holder.children.map((paint) => (paint === shown ? want : paint));
  const at = item.body?.indexOf(shown) ?? -1;
  if (at >= 0) item.body![at] = want;
  item.picture = want;
}
