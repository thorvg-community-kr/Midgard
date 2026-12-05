// Every shot in flight casts a small flat shadow on the ground (the user, 2026-12-05: "How about projectiles having
// shadows too?"), travelling the straight ground line from where it was loosed to where it lands while the shot itself
// lobs above it: the gap tells its height, and the shadow reaching its mark tells where and when it lands. Like the
// tree children's (`sprout-ground-shadow.ts`): flat black ovals in three tones by height, all in three shapes in one
// layer among the ground marks, positions rounded and sent again only when they change; nothing out of view.
import { project, type Point } from '../../engine/src/geometry';
import { Curves } from './outline-curves';
import { SceneNode, ShapeNode } from './paint';
import { sproutShadowRules } from './sprout-ground-shadow';
import type { RecipeName } from './particles/particle-recipes';
import type { WorldRendererState } from './world-renderer-state';
import { viewRect } from './world-depth';

export const shotShadowRules = {
  /** Shadows drawn at most. */
  most: 60,
  /** World px of air at which a shadow is smallest and palest, and how far it shrinks. */
  top: 30,
  least: 0.45,
  /** Half its length along its way and half its width, world px, by what flies; a kind not named casts none (a runner
   * skimming the ground, a chain's snap). */
  size: {
    arrow: [3.4, 0.8], 'note-shot': [2, 1.1], 'bone-arrow': [3.4, 0.8], 'fire-arrow': [3.4, 0.9], spit: [2.2, 1.2],
    bolt: [2.2, 1.2], fireball: [3.2, 1.9], icicle: [3, 0.9], 'volt-head': [1.8, 1.1], 'bolt-heal': [1.6, 1],
    'heal-mote': [1.5, 0.9], 'arcane-mote': [1.2, 0.8],
  } as Partial<Record<RecipeName, [number, number]>>,
};
interface Track {
  ax: number; ay: number; bx: number; by: number;
  rise: number; drop: number; arc: number;
  start: number; arrive: number;
  rx: number; ry: number; angle: number;
}
interface Shadows {
  layer: SceneNode;
  bands: ShapeNode[];
  curves: Curves[];
  tracks: Track[];
  key: string;
}
const all = new WeakMap<WorldRendererState, Shadows>();
function shadowsOf(s: WorldRendererState): Shadows {
  let t = all.get(s);
  if (!t) {
    const bands = sproutShadowRules.alpha.map((a) => new ShapeNode().fill(0, 0, 0, a));
    const layer = new SceneNode();
    for (const b of bands) layer.add(b);
    all.set(s, (t = { layer, bands, curves: bands.map(() => new Curves()), tracks: [], key: '' }));
  }
  const marks = s.combatGround.children;
  if (!marks.includes(t.layer)) s.combatGround.children = [...marks, t.layer];
  return t;
}
/** A shot of `kind` loosed `rise` px above `from` at `start` lands `drop` px above `to` at `arrive`, bowing `arc` px. */
export function castShotShadow(s: WorldRendererState, kind: RecipeName, from: Point, rise: number, to: Point, drop: number, arc: number, start: number, arrive: number): void {
  const size = shotShadowRules.size[kind];
  if (!size || arrive <= start) return;
  const t = shadowsOf(s), a = project(from.x, from.y), b = project(to.x, to.y);
  t.tracks.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, rise, drop, arc, start, arrive, rx: size[0], ry: size[1], angle: Math.atan2(b.y - a.y, b.x - a.x) });
  if (t.tracks.length > shotShadowRules.most * 4) t.tracks.splice(0, t.tracks.length - shotShadowRules.most * 4);
}
function oval(c: Curves, x: number, y: number, rx: number, ry: number, angle: number): void {
  const cos = Math.cos(angle), sin = Math.sin(angle), k = 0.5523,
    at = (u: number, v: number): [number, number] => [x + u * cos - v * sin, y + u * sin + v * cos];
  const p = (u: number, v: number) => at(u, v);
  c.moveTo(...p(rx, 0))
    .cubicTo(...p(rx, ry * k), ...p(rx * k, ry), ...p(0, ry))
    .cubicTo(...p(-rx * k, ry), ...p(-rx, ry * k), ...p(-rx, 0))
    .cubicTo(...p(-rx, -ry * k), ...p(-rx * k, -ry), ...p(0, -ry))
    .cubicTo(...p(rx * k, -ry), ...p(rx, -ry * k), ...p(rx, 0))
    .close();
}
/** Once a frame: each shot in flight now has its shadow where its ground line has come to. */
export function drawShotShadows(s: WorldRendererState, now: number): void {
  const t = all.get(s);
  if (!t) return;
  t.tracks = t.tracks.filter((k) => k.arrive > now);
  const view = s.viewWidth > 0 ? viewRect(s) : null, shown: [number, number, number, number, number, number][] = [];
  for (const k of t.tracks) {
    if (k.start > now || shown.length >= shotShadowRules.most) continue;
    const u = (now - k.start) / (k.arrive - k.start),
      x = k.ax + (k.bx - k.ax) * u, y = k.ay + (k.by - k.ay) * u;
    if (view && !view.contains(x, y)) continue;
    const air = k.rise * (1 - u) + k.drop * u + k.arc * 4 * u * (1 - u),
      h = Math.min(1, Math.max(0, air) / shotShadowRules.top),
      g = 1 - (1 - shotShadowRules.least) * h;
    shown.push([Math.round(x * 4) / 4, Math.round(y * 4) / 4, Math.round(k.rx * g * 8) / 8, Math.round(k.ry * g * 8) / 8,
      Math.round(k.angle * 16) / 16, h < 0.25 ? 0 : h < 0.6 ? 1 : 2]);
  }
  const key = shown.map((v) => v.join(',')).join(';');
  if (key === t.key) return;
  t.key = key;
  for (const c of t.curves) c.clear();
  for (const [x, y, rx, ry, angle, band] of shown) oval(t.curves[band], x, y, rx, ry, angle);
  t.bands.forEach((b, i) => b.curved(t.curves[i]));
}
