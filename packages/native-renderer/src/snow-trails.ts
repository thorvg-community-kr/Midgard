// Footprint trails in lying snow (the user, 2026-12-04: "When snow has settled, make footprint trails appear — for
// monsters and units, all of them (of course they disappear after a while)."): every footfall of Odin, a tree child or
// a monster on snow leaves a print, left and right by turns to the side of its way, pointing the way it goes, as large
// as the walker's foot. The dent is rime's shade with the snow it pushed up lit beside it, two flat tones on the ground
// under every unit. Prints lie `life` seconds and fade in flat steps.
//
// Not particles: a crowd of a hundred walkers leaves thousands of prints, more than the pool's whole budget. Prints are
// gathered by the half second they were pressed in, one dent shape and one lip shape a half second, so only the newest
// pair changes in a frame and the older ones only step their opacity, which costs nothing to send. Each print is a few
// straight steps (it is a few screen pixels across): ThorVG prepares every outline again whenever the view moves, and
// cubics cost it several times as much. Bounded by `most`; past it every walker's prints thin evenly by `hash01`.
// Nothing out of view, none with reduced motion. A picture only: the engine knows nothing of it.
import { palette } from '../../content/src/midgard-palette';
import { project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { Town } from '../../engine/src/town';
import { coverClimate, isAsh } from './ash-lies';
import { Curves } from './outline-curves';
import { SceneNode, ShapeNode } from './paint';
import { inSight } from './particles/particle-emitters';
import type { WorldRendererState } from './world-renderer-state';

export const snowTrailRules = {
  /** Seconds a print lies, the last `fade` of them fading in `steps` flat steps. */
  life: 8,
  fade: 3,
  steps: 3,
  /** Prints pressed in within this many seconds share one pair of shapes. */
  span: 0.5,
  /** Most prints lying at once; past it the prints of every walker thin evenly. */
  most: 2400,
  /** A print's length in pixels at zoom 1, for a walker of a tree child's size. */
  length: 3.4,
  /** And its width against that length's. */
  width: 1.3,
};
/** The dent, wider at the toe, and the lip of snow pushed up along one side: (along, across) in a print's length. */
const dent = [-0.5, 0, -0.38, -0.2, 0.1, -0.26, 0.46, -0.16, 0.5, 0.04, 0.3, 0.22, -0.1, 0.2, -0.4, 0.15];
const lip = [-0.42, 0.17, 0.05, 0.22, 0.4, 0.2, 0.06, 0.32, -0.32, 0.27];

interface Batch {
  start: number;
  node: SceneNode;
  dent: ShapeNode;
  lip: ShapeNode;
  dents: Curves;
  lips: Curves;
  /** Prints kept in it, and wanted while it was the newest. */
  count: number;
  wanted: number;
  dirty: boolean;
  shown: number;
  ash: boolean;
}
interface Trails {
  town: Town;
  layer: SceneNode;
  batches: Batch[];
  /** The share of prints kept now, from how many the last half second wanted. */
  share: number;
  last: number;
}
const trails = new WeakMap<WorldRendererState, Trails>();
const perBatch = () => Math.round((snowTrailRules.most * snowTrailRules.span) / snowTrailRules.life);

function trailsOf(s: WorldRendererState, town: Town): Trails {
  let t = trails.get(s);
  if (!t || t.town !== town) {
    if (t) s.combatGround.remove(t.layer);
    trails.set(s, (t = { town, layer: new SceneNode(), batches: [], share: 1, last: -Infinity }));
  }
  // Under every other ground mark (the dust kicked over a print), and back after the ground layer is rebuilt.
  if (!s.combatGround.children.includes(t.layer)) s.combatGround.children = [t.layer, ...s.combatGround.children];
  return t;
}
function open(t: Trails, now: number, ash = false): Batch {
  const last = t.batches.at(-1);
  t.share = last && now - last.start < 2 * snowTrailRules.span ? Math.min(1, perBatch() / Math.max(1, last.wanted)) : 1;
  const dents = new Curves(),
    lips = new Curves(),
    b: Batch = {
      start: now,
      node: new SceneNode(),
      // In Muspell's lying ash (`ash-lies.ts`) the dent is char and the lip pale ash.
      dent: new ShapeNode().fill(...(ash ? palette.ash.lit : palette.rime.shade)),
      lip: new ShapeNode().fill(...(ash ? palette.ashDrift.lit : palette.snow.lit)),
      ash,
      dents,
      lips,
      count: 0,
      wanted: 0,
      dirty: false,
      shown: 255,
    };
  b.node.add(b.dent).add(b.lip);
  t.layer.add(b.node);
  t.batches.push(b);
  return b;
}
function polygon(curves: Curves, loop: readonly number[], x: number, y: number, ca: number, sa: number, side: number, length: number): void {
  for (let i = 0; i < loop.length; i += 2) {
    const u = loop[i] * length,
      v = loop[i + 1] * length * snowTrailRules.width * side,
      gx = u * ca - v * sa,
      gy = u * sa + v * ca;
    // Laid on the ground, which the view sees at a slant: half as deep on the screen as across.
    if (i) curves.lineTo(x + gx, y + gy * 0.5);
    else curves.moveTo(x + gx, y + gy * 0.5);
  }
  curves.close();
}

/**
 * A print of the foot planted at `foot` (+`dx`, `dy` pixels), on the side `side` (1 or -1) of the way `heading`
 * (screen radians) the walker goes; `size` is against a tree child's foot, `id` and `step` choose it when prints thin.
 */
export function pressPrint(s: WorldRendererState, town: Town, foot: Point, dx: number, dy: number, heading: number, side: number, size: number, id: number, step: number): void {
  if (s.reducedMotion || !inSight(s, foot)) return;
  const t = trailsOf(s, town),
    now = town.clock();
  let b = t.batches.at(-1);
  const ash = isAsh(coverClimate(town));
  if (!b || now - b.start >= snowTrailRules.span || now < b.start || b.ash !== ash) b = open(t, now, ash);
  ++b.wanted;
  if (b.count >= perBatch() || (t.share < 1 && hash01(town.map().seed(), id, step, 0x5e1f) >= t.share)) return;
  ++b.count;
  b.dirty = true;
  const at = project(foot.x, foot.y),
    x = at.x + dx,
    y = at.y + dy,
    // The way on the ground: the screen's heading with its slant undone.
    g = Math.atan2(2 * Math.sin(heading), Math.cos(heading)),
    ca = Math.cos(g),
    sa = Math.sin(g),
    length = snowTrailRules.length * size;
  polygon(b.dents, dent, x, y, ca, sa, side, length);
  polygon(b.lips, lip, x, y, ca, sa, side, length);
}

/** Once a frame: the newest prints are sent, older ones step down and the oldest go. */
export function updateSnowTrails(s: WorldRendererState, town: Town): void {
  const t = trails.get(s);
  if (!t || t.town !== town) return;
  const now = town.clock(),
    r = snowTrailRules;
  // The clock went back (a load) or reduced motion came on: nothing lies.
  const clear = now < t.last - 1 || s.reducedMotion;
  t.last = now;
  t.batches = t.batches.filter((b) => {
    const age = now - b.start,
      out = Math.ceil(((age - (r.life - r.fade)) / r.fade) * r.steps);
    if (clear || out >= r.steps || age < -1) {
      t.layer.remove(b.node);
      return false;
    }
    const shown = Math.round(255 * (1 - Math.max(0, out) / r.steps));
    if (shown !== b.shown) b.node.opacity((b.shown = shown));
    if (b.dirty) {
      b.dirty = false;
      b.dent.curved(b.dents);
      b.lip.curved(b.lips);
    }
    return true;
  });
}
/** Prints lying now, for the studies. */
export const printsLying = (s: WorldRendererState): number => trails.get(s)?.batches.reduce((n, b) => n + b.count, 0) ?? 0;
