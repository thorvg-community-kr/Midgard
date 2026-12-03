// A tree given life writes its children's rune on the ground (the user, 2026-12-04: "make a rune glyph for each kind ...
// and have that glyph get drawn onto the ground, like rune magic"). As the tree draws down and its children come out, a
// thin rune circle and the glyph of the first child's kind are written stroke by stroke flat on the ground at the
// tree's foot, hold a moment and fade in flat steps. It lies in the ground layer (`combatGround`), under every tree and
// figure, so whoever stands on it or in front of it covers it. A picture only: nothing of it is in the engine or a save.
import { palette } from '../../content/src/midgard-palette';
import { project, type Point } from '../../engine/src/geometry';
import { clamp } from '../../engine/src/numeric';
import { kindColour } from '../../engine/src/kind-colours';
import { unitTypeOf, type UnitType } from '../../engine/src/unit-types';
import type { Town } from '../../engine/src/town';
import type { Person, TreeWorkEvent } from '../../engine/src/person';
import { SceneNode, ShapeNode } from './paint';
import { appendSmooth, appendTaperArc } from './combat-paint';
import type { WorldRendererState } from './world-renderer-state';

/** A stroke of a glyph: a polyline in the glyph's own square (x right, y toward the viewer, both -1 to 1). */
type Stroke = readonly (readonly [number, number])[];
/**
 * One Elder Futhark rune a kind: the worker Fehu (wealth gathered), the warrior Tiwaz (Týr's spear), the archer Eihwaz
 * (the yew bows are cut from), the mage Sowilo (the sun's bolt). Every worker variety shares the worker's.
 */
export const kindRunes: Readonly<Record<UnitType, readonly Stroke[]>> = {
  worker: [
    [[-0.22, 0.62], [-0.22, -0.62]],
    [[-0.22, -0.22], [0.36, -0.6]],
    [[-0.22, 0.16], [0.36, -0.22]],
  ],
  warrior: [
    [[0, 0.64], [0, -0.6]],
    [[-0.4, -0.2], [0, -0.62]],
    [[0, -0.62], [0.4, -0.2]],
  ],
  archer: [
    [[0, -0.62], [0, 0.62]],
    [[0, -0.62], [0.36, -0.3]],
    [[0, 0.62], [-0.36, 0.3]],
  ],
  mage: [
    [[-0.3, -0.62], [0.22, -0.18]],
    [[0.22, -0.18], [-0.22, 0.18]],
    [[-0.22, 0.18], [0.3, 0.62]],
  ],
};
export const birthRuneRules = {
  /** The circle's radius across the ground, in world pixels; the ground is seen at 2:1. About a tree child's size (the
   * user, 2026-12-04: "as big as a unit, and thin"). */
  radius: 9,
  /** The glyph's half-size against the circle's radius. */
  glyph: 0.62,
  /** Stroke widths in world pixels: the glyph's and the circle's. */
  stroke: 1.1,
  ring: 0.7,
  /** From the tree giving way: the writing begins, the circle takes, each stroke takes; then it holds and fades in steps. */
  begin: 0.12,
  circle: 0.34,
  each: 0.13,
  hold: 0.5,
  fade: 0.45,
  steps: 4,
  /** Runes on the ground at once, fewer in a crowd view. */
  most: 8,
  crowdMost: 3,
  /** The groove under the gilt: down this many world pixels, in the kind's shade. */
  groove: 0.5,
};
interface Rune {
  node: SceneNode;
  groove: ShapeNode;
  face: ShapeNode;
  at: Point;
  /** The first newborn, whose kind the rune is; read as the writing begins. */
  first: number;
  strokes: readonly Stroke[] | null;
  begins: number;
  /** Of the writing, how far the shapes were last built (-1 never). */
  written: number;
  still: boolean;
}
const runes = new WeakMap<WorldRendererState, { town: Town; list: Rune[] }>();
const runesOf = (s: WorldRendererState, town: Town) => {
  let state = runes.get(s);
  if (!state || state.town !== town) {
    for (const rune of state?.list ?? []) s.combatGround.remove(rune.node);
    runes.set(s, (state = { town, list: [] }));
  }
  return state;
};
const crowdView = (s: WorldRendererState) => s.sprouts.size + s.beasts.size > 120 && s.view.zoom < 4;
const writeSeconds = (strokes: number) => birthRuneRules.circle * 0.5 + strokes * birthRuneRules.each;
const lifeSeconds = (strokes: number) => writeSeconds(strokes) + birthRuneRules.hold + birthRuneRules.fade;

/** A tree gave way at `foot` (world tiles): its children's rune begins. */
export function beginBirthRune(s: WorldRendererState, town: Town, event: TreeWorkEvent, foot: Point): void {
  const state = runesOf(s, town),
    first = event.born?.length ? town.person(event.born[0]) : undefined,
    most = crowdView(s) ? birthRuneRules.crowdMost : birthRuneRules.most;
  if (!first || state.list.length >= most) return;
  const groove = new ShapeNode(),
    face = new ShapeNode().fill(...palette.gilt.lit),
    node = new SceneNode();
  node.add(groove).add(face);
  s.combatGround.add(node);
  state.list.push({ node, groove, face, at: project(foot.x, foot.y), first: first.id, strokes: null, begins: event.at + birthRuneRules.begin, written: -1, still: s.reducedMotion });
}

/** Once a frame: the runes go on being written, hold and fade. */
export function updateBirthRunes(s: WorldRendererState, town: Town): void {
  const state = runes.get(s);
  if (!state || state.town !== town || !state.list.length) return;
  const now = town.clock(), r = birthRuneRules;
  state.list = state.list.filter((rune) => {
    const age = now - rune.begins;
    if (!rune.strokes && age >= 0) {
      const kind = unitTypeOf(town.person(rune.first) ?? ({} as Person));
      rune.strokes = kindRunes[kind];
      // Drawn in the kind's own colour (the user, 2026-12-04: "draw the rune in each unit's colour").
      rune.face.fill(...kindColour(kind).lit);
      rune.groove.fill(...kindColour(kind).shade);
    }
    const strokes = rune.strokes ?? kindRunes.worker,
      life = lifeSeconds(strokes.length);
    if (age >= life || age < -1) {
      s.combatGround.remove(rune.node);
      return false;
    }
    // Written at once with reduced motion; else stroke by stroke as the children come out.
    const written = !rune.strokes ? -1 : rune.still ? 1 : clamp(age / writeSeconds(strokes.length), 0, 1);
    if (written !== rune.written) {
      rune.written = written;
      build(rune, rune.still ? 1e9 : Math.max(0, age));
    }
    // Then it fades in flat steps.
    const out = clamp((age - (life - r.fade)) / r.fade, 0, 1),
      step = Math.ceil(out * r.steps) / r.steps;
    rune.node.opacity(Math.round(255 * (age < 0 ? 0 : 1 - step)));
    return true;
  });
}

/** The circle and strokes as far as `age` seconds of writing have taken them. */
function build(rune: Rune, age: number): void {
  const r = birthRuneRules,
    { x: cx, y: cy } = rune.at;
  rune.groove.reset();
  rune.face.reset();
  const layers: [ShapeNode, number, number][] = [[rune.groove, r.groove, 0.3], [rune.face, 0, 0]];
  for (const [shape, dy, grow] of layers) {
    // The circle, drawn round from its back, written over `circle` seconds.
    // The circle is the kind's colour alone, no groove under it (the user, 2026-12-04: "no shading on the rune circle").
    const round = clamp(age / r.circle, 0, 1);
    if (round > 0.02 && shape === rune.face) {
      const a0 = -Math.PI * 0.55, ring = new ShapeNode();
      appendTaperArc(ring, r.radius, r.radius * 0.5, a0, a0 + Math.PI * 2 * round * 0.97, r.ring + grow, 0.12, 0.12, 0.5);
      copyInto(shape, ring, cx, cy + dy);
    }
    // The strokes one after another, beginning as the circle is half drawn.
    rune.strokes?.forEach((stroke, i) => {
      const t = clamp((age - r.circle * 0.5 - i * r.each) / r.each, 0, 1);
      if (t > 0.04) appendStroke(shape, stroke, t, cx, cy + dy, r.stroke + grow);
    });
  }
}
/** A shape's path laid into another, moved by (dx, dy). */
function copyInto(into: ShapeNode, from: ShapeNode, dx: number, dy: number): void {
  for (const c of from.commands) {
    if (c[0] === 'M') into.moveTo(c[1] + dx, c[2] + dy);
    else if (c[0] === 'L') into.lineTo(c[1] + dx, c[2] + dy);
    else if (c[0] === 'C') into.cubicTo(c[1] + dx, c[2] + dy, c[3] + dx, c[4] + dy, c[5] + dx, c[6] + dy);
    else if (c[0] === 'Z') into.close();
  }
}
/** `t` of a stroke as one rounded mark of `width`, laid flat on the ground (its depth halved) about (cx, cy). */
function appendStroke(shape: ShapeNode, stroke: Stroke, t: number, cx: number, cy: number, width: number): void {
  const r = birthRuneRules, size = r.radius * r.glyph;
  // Cut the polyline at its share t of its length.
  const lengths = stroke.slice(1).map((p, i) => Math.hypot(p[0] - stroke[i][0], p[1] - stroke[i][1])),
    total = lengths.reduce((a, b) => a + b, 0);
  let left = total * t;
  const pts: [number, number][] = [[stroke[0][0] * size, stroke[0][1] * size]];
  for (let i = 0; i < lengths.length && left > 0; i++) {
    const k = Math.min(1, left / lengths[i]), a = stroke[i], b = stroke[i + 1];
    pts.push([(a[0] + (b[0] - a[0]) * k) * size, (a[1] + (b[1] - a[1]) * k) * size]);
    left -= lengths[i];
  }
  // Each straight piece is a rounded bar, swelling a little in its middle; laid on the ground by halving its depth.
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i],
      len = Math.hypot(bx - ax, by - ay);
    if (len < 0.2) continue;
    const dx = (bx - ax) / len, dy = (by - ay) / len, nx = -dy, ny = dx,
      h = width / 2, tip = h * 0.7,
      mx = (ax + bx) / 2, my = (ay + by) / 2,
      loop = [
        ax - dx * tip, ay - dy * tip,
        ax + nx * h, ay + ny * h,
        mx + nx * h * 1.08, my + ny * h * 1.08,
        bx + nx * h, by + ny * h,
        bx + dx * tip, by + dy * tip,
        bx - nx * h, by - ny * h,
        mx - nx * h * 1.08, my - ny * h * 1.08,
        ax - nx * h, ay - ny * h,
      ];
    for (let j = 0; j < loop.length; j += 2) {
      loop[j] += cx;
      loop[j + 1] = cy + loop[j + 1] * 0.5;
    }
    appendSmooth(shape, loop, [], 0.8);
  }
}
