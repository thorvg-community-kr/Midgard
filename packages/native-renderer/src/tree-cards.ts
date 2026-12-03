// Trees, peaks and rocks seen from afar are drawn as pictures of themselves. The user wrote on 2026-12-02,
// "Optimise the tree drawing and bring back the wide composition first.": the new land has about three times the
// trees of the old shore, and at a wide view each of them was its three or four outlines with their gradients,
// prepared again by ThorVG whenever the wind swayed them (every canopy, 24 times a second) and drawn with a stencil
// each, so the wide title cost several times the old one. Below `cardRules.zoom` a piece of scenery is rasterised
// once, at the texels a world unit the screen shows it at, into a picture held in its own scene: the wind, the fade
// in front of the fight and the felling still move and thin that scene, and a picture costs nothing to move. At the
// closest view, nearby scenery keeps its outlines if the card would have to be stretched. Like the horde's cards
// (`monster-cards.ts`).
import { PictureNode, SceneNode, ShapeNode, type Shade } from './paint';
import { toned } from './webcanvas-adapter';
import type { WorldRendererState } from './world-renderer-state';
import { sceneryBox } from './scenery-batches';
import { viewRect } from './world-depth';

export const cardRules = {
  /** At this zoom and wider, scenery is drawn from its pictures: the game held on a phone (1.06 at three device pixels
   * a pixel, where a picture's edge is a third of a pixel). Closer, only what stands in the land beyond: the desktop's
   * game (2.46 at its widest and usual) keeps the outlines of the play area, where a picture's edge would be a soft
   * pixel, and draws the dimmed forests beyond from their pictures. */
  zoom: 2,
  /** Closer in too, a canopy in view uses a picture while its edge can stay as sharp as its outlines. A picture
   * skews about its foot, where ThorVG would prepare its three or four outlines at every step of the wind. */
  close: true,
  /** Milliseconds a frame spent making pictures at most; what has none yet is drawn as outlines meanwhile. */
  budget: 3,
  /** Texels a world unit, by the screen pixels one is drawn at: the first that is at least as many. */
  densities: [1, 1.5, 2, 2.5, 3, 4, 6] as const,
  /** A picture is kept while the screen shows it at no more than this many of its texels a pixel, or this many times
   * fewer: a zoom easing between notches does not make every picture again. */
  keep: [0.9, 2.2] as const,
  /** Bytes of pictures kept; past it those of scenery out of view are let go (made again when seen). */
  mostBytes: 128 * 1024 * 1024,
};
interface Card {
  picture: PictureNode;
  density: number;
  shade: Shade | undefined;
  /** The scene's children when the picture was made: drawn again (a felling, the snow) is made again. */
  shapes: readonly ShapeNode[];
}
const cards = new WeakMap<SceneNode, Card>();
/** Pictures made since the page began, and scenery drawn from one in the last frame: for the studies. */
export const treeCardCounts = { made: 0, shown: 0 };

/** Shows every piece of scenery in view as its picture when the view is wide enough, else as its outlines. */
export function showTreeCards(s: WorldRendererState): void {
  const on = !s.editorView && !s.sceneView,
    wide = on && s.view.zoom <= cardRules.zoom,
    pixels = s.view.zoom * (s.pixelRatio || 1),
    most = cardRules.densities[cardRules.densities.length - 1],
    density = cardRules.densities.find((d) => pixels <= d) ?? most,
    minimum = pixels * cardRules.keep[0],
    from = performance.now(),
    // At maximum zoom even the highest density can be too low for nearby scenery. Baking it would fail the
    // density check on the next frame. Distant scenery can keep a picture at the highest available density.
    close = on && !wide && cardRules.close && minimum <= most,
    view = close ? viewRect(s) : null,
    // What stands in view, its sway's reach to either side included.
    inView = (scene: SceneNode) => {
      const box = sceneryBox(scene);
      return !!box && !!view && box.x - 16 < view.x + view.w && box.x + box.w + 16 > view.x && box.y < view.y + view.h && box.y + box.h > view.y;
    };
  let shown = 0;
  for (let i = 0; i < s.rowTrees.length; i++) {
    const row = s.rowTrees[i];
    // A row out of view keeps what it shows until it comes into view.
    if (!row.alpha) continue;
    for (const child of row.children) {
      if (!(child instanceof SceneNode)) continue;
      let card = cards.get(child);
      // Closer in, what stands in the land beyond keeps its picture: dimmed under the dusk, never worked or picked.
      const beyond = on && !!child.shade && !child.shade.rise && child.shade.strength > 0;
      // Close in, a picture off the view is left as it is: it is looked at again when it comes into view.
      if (close && card && !wide && !beyond && !inView(child)) {
        ++shown;
        continue;
      }
      if (!wide && !beyond && !(close && (card || inView(child)))) {
        if (card) outlines(child, card);
        continue;
      }
      if (card && (card.density < Math.min(minimum, most) || card.density > pixels * cardRules.keep[1] || card.shade !== child.shade || !sameShapes(child, card))) {
        drop(child, card);
        card = undefined;
      }
      if (!card) {
        if (performance.now() - from >= cardRules.budget) continue;
        try {
          card = make(child, density) ?? undefined;
        } catch {
          // A page without a drawing canvas (a test, an old browser) draws the outlines.
          drawable = false;
        }
        if (!card) continue;
        cards.set(child, card);
        kept.set(child, card);
        keptBytes += card.picture.data.length;
        child.add(card.picture);
      }
      picture(child, card);
      ++shown;
    }
  }
  treeCardCounts.shown = shown;
  if (keptBytes > cardRules.mostBytes) {
    // Let go of what is out of view first, then of anything, until under the budget.
    for (const pass of [false, true])
      for (const [scene, card] of kept) {
        if (keptBytes <= cardRules.mostBytes * 0.75) return;
        if (!pass && inView(scene)) continue;
        drop(scene, card);
      }
  }
}
/** Every scene with a picture, in the order they were made, and the bytes of their pictures. */
const kept = new Map<SceneNode, Card>();
let keptBytes = 0;
const inView = (scene: SceneNode): boolean => scene.holders?.some((row) => row.alpha > 0) ?? false;
function drop(scene: SceneNode, card: Card): void {
  outlines(scene, card);
  scene.remove(card.picture);
  cards.delete(scene);
  if (kept.delete(scene)) keptBytes -= card.picture.data.length;
}
function sameShapes(scene: SceneNode, card: Card): boolean {
  let n = 0;
  for (const child of scene.children) {
    if (child === card.picture) continue;
    if (child !== card.shapes[n++]) return false;
  }
  return n === card.shapes.length;
}
function picture(scene: SceneNode, card: Card): void {
  for (const shape of card.shapes) if (shape.alpha) shape.opacity(0);
  if (card.picture.alpha !== 255) card.picture.opacity(255);
}
function outlines(scene: SceneNode, card: Card): void {
  for (const shape of card.shapes) if (shape.alpha !== 255) shape.opacity(255);
  if (card.picture.alpha) card.picture.opacity(0);
}

let canvas: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
/** False once no canvas can be had (a test, an old browser): scenery is then always its outlines. */
let drawable = true;
const css = (c: readonly number[]) => `rgba(${c[0]},${c[1]},${c[2]},${(c[3] ?? 255) / 255})`;
/** The scene's own outlines, fills and gradients through a 2D canvas, at `d` texels a world unit. */
function make(scene: SceneNode, d: number): Card | null {
  if (!drawable) return null;
  const shapes: ShapeNode[] = [];
  for (const child of scene.children) {
    if (!(child instanceof ShapeNode)) return null;
    if (child.rings || child.curves || child.clipper || child.masking || (child.matrix[0] !== 1 || child.matrix[4] !== 1 || child.matrix[1] || child.matrix[2] || child.matrix[3] || child.matrix[5])) return null;
    if (child.strokeColor && child.width) return null;
    shapes.push(child);
  }
  if (!shapes.length) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const at = (x: number, y: number) => {
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  };
  for (const shape of shapes)
    for (const c of shape.commands)
      if (c[0] === 'M' || c[0] === 'L') at(c[1], c[2]);
      else if (c[0] === 'C') { at(c[1], c[2]); at(c[3], c[4]); at(c[5], c[6]); }
      else if (c[0] === 'R') { at(c[1], c[2]); at(c[1] + c[3], c[2] + c[4]); }
      else if (c[0] === 'E') { at(c[1] - c[3], c[2] - c[4]); at(c[1] + c[3], c[2] + c[4]); }
  if (!Number.isFinite(left + right + top + bottom)) return null;
  const x0 = Math.floor(left * d) - 1,
    y0 = Math.floor(top * d) - 1,
    w = Math.ceil(right * d) + 1 - x0,
    h = Math.ceil(bottom * d) + 1 - y0;
  if (w <= 0 || h <= 0 || w * h > 1024 * 1024) return null;
  if (typeof OffscreenCanvas === 'undefined') {
    drawable = false;
    return null;
  }
  if (!canvas || canvas.width < w || canvas.height < h) {
    canvas = new OffscreenCanvas(Math.max(w, canvas?.width ?? 0), Math.max(h, canvas?.height ?? 0));
    context = canvas.getContext?.('2d', { willReadFrequently: true }) ?? null;
  }
  const g = context;
  if (!g) {
    drawable = false;
    return null;
  }
  const shade = scene.shade?.rise || scene.shade?.whole ? undefined : scene.shade;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(d, 0, 0, d, -x0, -y0);
  for (const shape of shapes) {
    if (!shape.alpha) continue;
    const path = new Path2D();
    for (const c of shape.commands)
      switch (c[0]) {
        case 'M': path.moveTo(c[1], c[2]); break;
        case 'L': path.lineTo(c[1], c[2]); break;
        case 'C': path.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]); break;
        case 'Z': path.closePath(); break;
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
    const gradient = shape.gradient;
    if (gradient) {
      const [a, b, c2, e] = gradient.coordinates,
        fill = gradient.type === 'radial' ? g.createRadialGradient(a, b, 0, a, b, c2) : g.createLinearGradient(a, b, c2, e);
      for (const stop of gradient.stops) fill.addColorStop(Math.max(0, Math.min(1, stop.offset)), css(toned(stop.color, shade)));
      g.fillStyle = fill;
    } else if (shape.color) g.fillStyle = css(toned(shape.color, shade));
    else continue;
    g.globalAlpha = shape.alpha / 255;
    g.fill(path, shape.rule === 'evenOdd' ? 'evenodd' : 'nonzero');
  }
  g.globalAlpha = 1;
  const pixels = g.getImageData(0, 0, w, h).data,
    // ThorVG takes the colours already weighed by their cover: weighed in place, no second copy to collect.
    rgba = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 255) continue;
    rgba[i] = (rgba[i] * a + 127) / 255;
    rgba[i + 1] = (rgba[i + 1] * a + 127) / 255;
    rgba[i + 2] = (rgba[i + 2] * a + 127) / 255;
  }
  ++treeCardCounts.made;
  const made = new PictureNode(rgba, w, h, 'ABGR8888').size(w / d, h / d).translate(x0 / d, y0 / d);
  made.opacity(0);
  return { picture: made, density: d, shade: scene.shade, shapes };
}
