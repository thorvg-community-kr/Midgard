// Every tree child's ground shadow: a flat dark oval at its feet, like Odin's and the monsters', kept on the ground
// while the body leaves it (a hop, a leap) and smaller and fainter the higher the body is. All of them are three shapes
// (one a tone) over the ground marks and under every unit, so a struck child's flash or a crowd picture never touches them.
import { Curves } from './outline-curves';
import { SceneNode, ShapeNode } from './paint';
import type { WorldRendererState } from './world-renderer-state';

/** The oval at a first-tier child's feet, its tones by height and how far it shrinks at `top` world px of air. */
export const sproutShadowRules = { rx: 3.2, ry: 1.25, alpha: [96, 78, 60], top: 8, least: 0.6 };

interface Spot {
  x: number;
  y: number;
  k: number;
  band: number;
  shown: boolean;
  frame: number;
}
interface Shadows {
  layer: SceneNode;
  bands: ShapeNode[];
  curves: Curves[];
  spots: Map<object, Spot>;
  frame: number;
  key: string;
}
const all = new WeakMap<WorldRendererState, Shadows>();

function shadowsOf(s: WorldRendererState): Shadows {
  let t = all.get(s);
  if (!t) {
    const bands = sproutShadowRules.alpha.map((a) => new ShapeNode().fill(0, 0, 0, a));
    const layer = new SceneNode();
    for (const b of bands) layer.add(b);
    all.set(s, (t = { layer, bands, curves: bands.map(() => new Curves()), spots: new Map(), frame: 0, key: '' }));
  }
  // Last of the ground marks, as Odin's and a monster's oval stand over a run's streaks, and back after a rebuild.
  const marks = s.combatGround.children;
  if (marks.at(-1) !== t.layer) s.combatGround.children = [...marks.filter((c) => c !== t.layer), t.layer];
  return t;
}
export function beginSproutShadows(s: WorldRendererState): void {
  shadowsOf(s).frame++;
}
/** This child is still on the field this frame (its spot is kept even when its drawing is not redone). */
export function keepSproutShadow(s: WorldRendererState, sprite: object): void {
  const t = shadowsOf(s);
  let spot = t.spots.get(sprite);
  if (!spot) t.spots.set(sprite, (spot = { x: 0, y: 0, k: 1, band: 0, shown: false, frame: 0 }));
  spot.frame = t.frame;
}
export function hideSproutShadow(s: WorldRendererState, sprite: object): void {
  const spot = all.get(s)?.spots.get(sprite);
  if (spot) spot.shown = false;
}
/** Its feet's ground point on screen, its size (tier and the making) and the body's height above it, in world px. */
export function placeSproutShadow(s: WorldRendererState, sprite: object, x: number, y: number, size: number, air: number): void {
  const spot = all.get(s)?.spots.get(sprite);
  if (!spot) return;
  const h = Math.min(1, Math.max(0, air) / (sproutShadowRules.top * size));
  spot.x = Math.round(x * 4) / 4;
  spot.y = Math.round(y * 4) / 4;
  spot.k = Math.round(size * (1 - (1 - sproutShadowRules.least) * h) * 20) / 20;
  spot.band = h < 0.25 ? 0 : h < 0.6 ? 1 : 2;
  spot.shown = true;
}
function oval(c: Curves, x: number, y: number, rx: number, ry: number): void {
  const kx = rx * 0.5523, ky = ry * 0.5523;
  c.moveTo(x + rx, y)
    .cubicTo(x + rx, y + ky, x + kx, y + ry, x, y + ry)
    .cubicTo(x - kx, y + ry, x - rx, y + ky, x - rx, y)
    .cubicTo(x - rx, y - ky, x - kx, y - ry, x, y - ry)
    .cubicTo(x + kx, y - ry, x + rx, y - ky, x + rx, y)
    .close();
}
/** Drops the children gone this frame and sends the ovals again only when one moved, grew or changed its tone. */
export function endSproutShadows(s: WorldRendererState): void {
  const t = all.get(s);
  if (!t) return;
  let key = '';
  for (const [sprite, spot] of t.spots) {
    if (spot.frame !== t.frame) t.spots.delete(sprite);
    else if (spot.shown) key += `${spot.x},${spot.y},${spot.k},${spot.band};`;
  }
  if (key === t.key) return;
  t.key = key;
  for (const c of t.curves) c.clear();
  for (const spot of t.spots.values())
    if (spot.shown && spot.frame === t.frame)
      oval(t.curves[spot.band], spot.x, spot.y, sproutShadowRules.rx * spot.k, sproutShadowRules.ry * spot.k);
  t.bands.forEach((b, i) => b.curved(t.curves[i]));
}
