import { Weather, type Climate } from '../../engine/src/climate';
import { project, unproject, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { Rect } from '../../native-ui/src/types';
import { SceneNode, type Rgb } from './paint';
import { burstAt } from './particles/particle-emitters';
import { particlesOf } from './particles/particle-system';
import { toneOf } from './particles/particle-tones';
import { mix } from './vector-paint';
import type { WorldRendererState } from './world-renderer-state';

interface Crown {
  life: number;
  tree: SceneNode;
  foot: Point;
  bounds: Rect;
}
const crowns = new WeakMap<SceneNode, Crown>();
export function registerLeafCrown(tree: SceneNode, foot: Point, bounds: Rect, life = 1): void {
  crowns.set(tree, { tree, foot, bounds, life });
}

const inSight = (s: WorldRendererState, at: Point): boolean =>
  !s.fogged || s.mistLifted || s.currentVisibility.sample(at) >= 119;

/** A gust visits one living crown in view. Only the release needs to look through the tree rows. */
function nearestCrown(s: WorldRendererState, targetX: number, targetY: number): Crown | undefined {
  const halfW = s.viewWidth / (2 * s.view.zoom), halfH = s.viewHeight / (2 * s.view.zoom);
  let best: Crown | undefined, nearest = Infinity;
  for (let row = 0; row < s.rowCanopies.length; row++) {
    if (!s.rowTrees[row].alpha) continue;
    for (const tree of s.rowCanopies[row]) {
      const crown = crowns.get(tree);
      if (!crown) continue;
      const box = crown.bounds, x = box.x + box.w * 0.5, y = box.y + box.h * 0.5;
      if (Math.abs(x - s.view.x) > halfW || Math.abs(y - s.view.y) > halfH) continue;
      const gap = (x - targetX) ** 2 + (y - targetY) ** 2;
      if (gap < nearest && inSight(s, crown.foot)) {
        nearest = gap;
        best = crown;
      }
    }
  }
  return best;
}

/** The face and the fold of a loose leaf: green, or rust on browned land, going gold in autumn. */
export function leafColors(autumn: number, tint: number, life = 1): { face: Rgb; fold: Rgb } {
  const green = mix([100, 132, 76], [139, 151, 83], tint);
  const rust = mix([126, 73, 67], [158, 94, 68], tint);
  const face = mix(mix(rust, green, life), [177, 124, 61], autumn);
  return { face, fold: mix(face, [40, 54, 38], 0.48) };
}

const gustPeriod = 2.5;
/** Now and then a gust takes a leaf or two from a living crown in view: `shed-leaf` particles. */
export class WindLeaves {
  private gust = -1;
  private lastTime = -1;

  clear(): void {
    this.gust = -1;
    this.lastTime = -1;
  }

  update(s: WorldRendererState, town: Town, climate: Readonly<Climate>, seconds: number): void {
    if (s.editorView || s.reducedMotion || s.view.zoom < 0.65 || !s.viewWidth || !s.viewHeight || !s.rows.length) {
      this.clear();
      return;
    }
    if (seconds < this.lastTime) this.clear();
    this.lastTime = seconds;
    const seed = town.map().seed(),
      gust = Math.floor(seconds / gustPeriod);
    if (gust !== this.gust) {
      const release = (gust + 0.12 + 0.48 * hash01(seed, gust, 0, 1)) * gustPeriod;
      if (seconds >= release) {
        this.gust = gust;
        // Even a clear day's stronger breezes can catch a loose leaf before the whole tree sways.
        const canShed = climate.wind > 0.14 && climate.snow <= 0.3 && climate.weather !== Weather.Snow;
        const chance = 0.42 + 0.85 * climate.wind + 0.14 * climate.autumn;
        if (canShed && hash01(seed, gust, 0, 2) < chance) this.release(s, town, seed, gust, climate);
      }
    }
  }

  private release(s: WorldRendererState, town: Town, seed: number, gust: number, climate: Readonly<Climate>): void {
    const crown = nearestCrown(
      s,
      s.view.x + (hash01(seed, gust, 0, 3) - 0.5) * s.viewWidth / s.view.zoom,
      s.view.y + (hash01(seed, gust, 0, 4) - 0.5) * s.viewHeight / s.view.zoom,
    );
    if (!crown) return;
    const { foot, bounds, tree } = crown;
    const groundY = project(foot.x, foot.y).y + 0.8, m = tree.matrix, now = particlesOf(s, town).worldNow();
    const count = 1 + Math.floor(1.2 * climate.wind + 0.55 * climate.autumn + hash01(seed, gust, 0, 5));
    for (let i = 0; i < count; i++) {
      const part = (salt: number) => hash01(seed, gust, i, salt);
      const bx = bounds.x + bounds.w * (0.54 + 0.15 * part(6));
      const by = bounds.y + bounds.h * (0.36 + 0.28 * part(7));
      const start = { x: m[0] * bx + m[1] * by + m[2], y: m[3] * bx + m[4] * by + m[5] };
      const travel = (38 + 62 * climate.wind) * (0.85 + 0.5 * part(8));
      const colors = leafColors(climate.autumn, part(9), crown.life);
      // Downwind is screen-right, along a single ground depth: it is sorted half way along its flight.
      burstAt(s, town, 'shed-leaf', {
        foot: unproject(start.x + travel * 0.5, groundY), dx: start.x - (start.x + travel * 0.5), dy: start.y - groundY,
        angle: 0, seed: (gust * 64 + i) >>> 0, at: now + i * (0.14 + 0.22 * part(10)), ground: groundY,
        tones: [toneOf(colors.face)], toneB: toneOf(colors.fold),
        change: { speed: travel, life: 2.7 + part(11), size: 0.78 + 0.4 * part(13) },
      });
    }
  }
}
