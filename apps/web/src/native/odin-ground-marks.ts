// Odin's marks lie on the ground under every figure, like the hover ring: his own gilt ring while he leads,
// the standard and a broken rust rim where a posted line holds.
// A handful of fighters still get a ring each; a crowd gets none: eighty rings are noise.
import { SceneNode, ShapeNode } from '../../../../packages/native-renderer/src/paint';
import { appendTaperArc, groundRadii, tone } from '../../../../packages/native-renderer/src/combat-paint';
import { distance, project } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { bandMembers } from '../../../../packages/engine/src/odin-band';
import { Tool } from '../../../../packages/engine/src/game-tools';
import type { GameAppState } from './game-app-state';
import type { GameCommandApp } from './game-commands';
import { experiment } from '../../../../packages/engine/src/experiments';
import { slotsOf } from '../../../../packages/engine/src/night-roles';
import type { UnitType } from '../../../../packages/engine/src/unit-types';
import type { Point } from '../../../../packages/engine/src/geometry';
import { mergeShown, shownDrag } from './unit-drag';
import { selected, shownLine } from './unit-select';
import { unitTypeOf } from '../../../../packages/engine/src/unit-types';

/** Up to this many of the band have a ring each; a larger band is read as a crowd round Odin's own ring. */
const ringsUpTo = 8;
interface Marks {
  root: SceneNode;
  /** Odin's own ring, wider than a fighter's and gilt: where he is in a crowd. */
  odin: ShapeNode;
  standard: SceneNode;
  /** The ground a posted crowd holds: short rust strokes on its rim. */
  line: ShapeNode;
  lineReach: number;
  members: { node: ShapeNode; posted?: boolean }[];
  /** With the rounds on: every placed unit's spot, a short rust stroke each, laid again only when they change; the
   * unit being dragged (a sand ring) and where it would be let go (a gilt ring). */
  placed: SceneNode;
  spots: ShapeNode[];
  placedKey: string;
  dragFrom: ShapeNode;
  dragTo: ShapeNode;
  /** Rings that follow a unit (the selection, merge partners): moved every frame to where it is drawn, never laid again. */
  rings: { node: ShapeNode; look: string }[];
}
const retained = new WeakMap<SceneNode, Marks>();
function build(): Marks {
  const root = new SceneNode(),
    standard = new SceneNode(),
    sand = tone.sand,
    ink = tone.ink,
    rust = tone.rust;
  // The standard: a dark patch of ground, a pole and a cloth in two flat tones.
  const patch = new ShapeNode().appendCircle(0, 0, 26, 13).fill(ink[0], ink[1], ink[2], 60),
    rim = new ShapeNode(),
    pole = new ShapeNode().appendRect(-1.5, -40, 3, 42, 1.5, 1.5).fill(ink[0], ink[1], ink[2], 255),
    cloth = new ShapeNode()
      .moveTo(1.5, -40)
      .cubicTo(8, -43, 14, -37, 21, -39)
      .lineTo(17, -31)
      .lineTo(21, -24)
      .cubicTo(14, -22, 8, -27, 1.5, -24)
      .close()
      .fill(rust[0], rust[1], rust[2], 255),
    fold = new ShapeNode()
      .moveTo(1.5, -31)
      .cubicTo(8, -33, 13, -29, 18, -30)
      .lineTo(21, -24)
      .cubicTo(14, -22, 8, -27, 1.5, -24)
      .close()
      .fill(ink[0], ink[1], ink[2], 70);
  appendTaperArc(rim, 26, 13, -Math.PI * 0.95, Math.PI * 0.85, 3, 0.25, 0.3, 0.5);
  rim.fill(rust[0], rust[1], rust[2], 230);
  standard.add(patch).add(rim).add(pole).add(cloth).add(fold);
  const own = new ShapeNode(),
    gilt = tone.ochre;
  appendTaperArc(own, 16, 8, -Math.PI * 0.95, Math.PI * 0.85, 3.4, 0.25, 0.3, 0.5);
  own.fill(gilt[0], gilt[1], gilt[2], 245);
  const line = new ShapeNode(),
    placed = new SceneNode(),
    dragFrom = new ShapeNode(),
    dragTo = new ShapeNode();
  appendTaperArc(dragFrom, 11, 5.5, -Math.PI * 0.95, Math.PI * 0.85, 2.6, 0.25, 0.3, 0.5);
  dragFrom.fill(sand[0], sand[1], sand[2], 235);
  appendTaperArc(dragTo, 12, 6, -Math.PI * 0.95, Math.PI * 0.85, 3, 0.25, 0.3, 0.5);
  dragTo.fill(gilt[0], gilt[1], gilt[2], 245);
  root.add(line).add(placed).add(standard).add(own).add(dragFrom).add(dragTo);
  return { root, odin: own, standard, line, lineReach: -1, members: [], placed, spots: [], placedKey: '', dragFrom, dragTo, rings: [] };
}
function memberMark(mark: Marks['members'][number], posted: boolean): void {
  if (mark.posted === posted) return;
  mark.posted = posted;
  const color = posted ? tone.rust : tone.sand;
  mark.node.reset();
  appendTaperArc(mark.node, 10, 5, -Math.PI * 0.95, Math.PI * 0.85, 2.6, 0.25, 0.3, 0.5);
  mark.node.fill(color[0], color[1], color[2], 235);
}
/** The rim of a posted crowd: four short strokes, at its ends and its sides, never a closed ring. */
function lineMark(marks: Marks, reach: number): void {
  if (marks.lineReach === reach) return;
  marks.lineReach = reach;
  const { rx, ry } = groundRadii(reach),
    rust = tone.rust;
  marks.line.reset();
  for (let i = 0; i < 4; i++) appendTaperArc(marks.line, rx, ry, (i * Math.PI) / 2 - 0.34, (i * Math.PI) / 2 + 0.34, 3.2, 0.3, 0.3, 0.5);
  marks.line.fill(rust[0], rust[1], rust[2], 220);
}
/** Lays this frame's marks, before the renderer syncs the world. */
export function odinGroundMarks(app: GameAppState): void {
  const renderer = app.renderer,
    layer = 'combatGround' in renderer && renderer.combatGround instanceof SceneNode ? renderer.combatGround : null;
  if (!layer) return;
  const town = app.town,
    odin = town.titleShowcase ? null : odinOf(town);
  let marks = retained.get(layer);
  if (!odin) {
    if (marks?.root.alpha) marks.root.opacity(0);
    return;
  }
  if (!marks) retained.set(layer, (marks = build()));
  if (!layer.children.includes(marks.root)) layer.add(marks.root);
  marks.root.opacity(255);
  const here = project(odin.position.x, odin.position.y);
  // Shown while he leads a band: alone on the shore he needs no mark.
  marks.odin.translate(here.x, here.y).opacity(town.band.members.length && !odin.inside ? 255 : 0);
  const band = town.band,
    everyone = bandMembers(town),
    crowd = everyone.length > ringsUpTo,
    members = crowd ? [] : everyone,
    post = band.posted && band.formedAt ? project(band.formedAt.x, band.formedAt.y) : null;
  if (post) marks.standard.translate(post.x, post.y).opacity(255);
  else marks.standard.opacity(0);
  if (post && crowd) {
    // As wide as those who hold, in half tiles so that the rim does not breathe with every step.
    let reach = 1;
    for (const p of everyone) if (p.holding) reach = Math.max(reach, distance(p.position, band.formedAt!));
    lineMark(marks, Math.ceil((reach + 0.4) * 2) / 2);
    marks.line.translate(post.x, post.y).opacity(255);
  } else marks.line.opacity(0);
  while (marks.members.length < members.length) {
    const mark = { node: new ShapeNode() };
    marks.members.push(mark);
    marks.root.add(mark.node);
  }
  placedMarks(marks, app);
  marks.members.forEach((mark, i) => {
    const p = members[i];
    if (!p || p.inside) {
      mark.node.opacity(0);
      return;
    }
    memberMark(mark, band.posted);
    const at = project(p.position.x, p.position.y);
    mark.node.translate(at.x, at.y).opacity(255);
  });
}
/** Each kind's tone for its slots' marks; an empty slot is a faint ring of ink. */
const kindTone: Record<UnitType, readonly number[]> = { worker: tone.sand, warrior: tone.rust, archer: tone.sage, mage: tone.frost, breaker: tone.ochre };
/** A slot's mark: a small flat diamond lying on the ground, at `x`, `y` (world pixels). */
const diamond = (node: ShapeNode, x: number, y: number, r = 4) => node.moveTo(x - r, y).lineTo(x, y - r / 2).lineTo(x + r, y).lineTo(x, y + r / 2).close();
/** An advance's path: short dashes along it and a chevron at its end. */
function pathMarks(node: ShapeNode, from: Point, path: readonly Point[]): void {
  let a = project(from.x, from.y);
  for (const q of path) {
    const b = project(q.x, q.y), len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.floor(len / 9);
    for (let i = 1; i < n; ++i) {
      const t = i / n;
      node.appendCircle(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 1.6, 0.9);
    }
    a = b;
  }
  const last = path.length > 1 ? project(path[path.length - 2].x, path[path.length - 2].y) : project(from.x, from.y),
    end = project(path[path.length - 1].x, path[path.length - 1].y),
    dir = Math.atan2(end.y - last.y, end.x - last.x),
    tip = (r: number, turn: number) => [end.x + Math.cos(dir + turn) * r, end.y + Math.sin(dir + turn) * r * 0.6] as const;
  const [x0, y0] = tip(6, 0), [x1, y1] = tip(6, 2.5), [x2, y2] = tip(3, Math.PI), [x3, y3] = tip(6, -2.5);
  node.moveTo(x0, y0).lineTo(x1, y1).lineTo(x2, y2).lineTo(x3, y3).close();
}
/** The formation's slots, their paths and the drag (`unit-drag.ts`), with the rounds on; laid again only on a change. */
function placedMarks(marks: Marks, app: GameAppState): void {
  const on = experiment('rounds'),
    slots = on ? slotsOf(app.town) : [],
    drag = on ? shownDrag(app as unknown as GameCommandApp) : null,
    partners = on ? mergeShown(app) : null,
    chosen = on ? selected(app.town).map((id) => app.town.person(id)?.position).filter((q): q is Point => !!q) : [],
    // Rings on units follow them each frame: baked into the laid marks they jumped by tenths of a tile as they moved.
    rings: { at: Point; r: number; c: readonly number[]; alpha: number }[] = [
      ...chosen.map((at) => ({ at, r: 5, c: tone.ochre, alpha: 230 })),
      ...(partners?.at ?? []).map((at) => ({ at, r: 6, c: partners!.four ? tone.ochre : tone.ink, alpha: partners!.four ? 230 : 120 })),
    ],
    // A line being drawn (`unit-select.ts`): each one's place by its kind, and a flat arrow of its front.
    line = on ? shownLine(app as unknown as GameCommandApp) : null,
    key = slots.map((s) => `${s.kind}${s.unit >= 0 ? '' : '_'}${s.at.x.toFixed(2)},${s.at.y.toFixed(2)}${s.path.map((q) => `>${q.x.toFixed(1)},${q.y.toFixed(1)}`).join('')}`).join(' ') +
      (drag ? `|${drag.at.x.toFixed(2)},${drag.at.y.toFixed(2)}${drag.path.map((q) => `>${q.x.toFixed(1)},${q.y.toFixed(1)}`).join('')}` : '') +
      (line ? `|l${line.places.map((q) => `${q.at.x.toFixed(2)},${q.at.y.toFixed(2)}`).join(' ')}` : '');
  if (key !== marks.placedKey) {
    marks.placedKey = key;
    const nodes = new Map<string, ShapeNode>(), node = (name: string) => {
      let n = nodes.get(name);
      if (!n) nodes.set(name, (n = new ShapeNode()));
      return n;
    };
    for (const slot of slots) {
      const at = project(slot.at.x, slot.at.y);
      if (slot.unit >= 0) diamond(node(slot.kind), at.x, at.y);
      else node('empty').appendCircle(at.x, at.y, 5, 2.5);
      if (slot.path.length) pathMarks(node('path'), slot.at, slot.path);
    }
    if (line) {
      for (const { unit, at: q } of line.places) {
        const at = project(q.x, q.y);
        diamond(node(unitTypeOf(unit)), at.x, at.y, 5);
      }
      // The arrow: from the line's middle, a short way forward.
      pathMarks(node('drag'), line.middle, [{ x: line.middle.x + line.front.x * 1.6, y: line.middle.y + line.front.y * 1.6 }]);
    }
    if (drag) {
      const at = project(drag.at.x, drag.at.y);
      diamond(node('drag'), at.x, at.y, 6);
      if (drag.path.length) pathMarks(node('drag'), drag.at, drag.path);
    }
    for (const n of marks.spots) marks.placed.remove(n);
    marks.spots = [];
    for (const [name, n] of nodes) {
      const c = name === 'empty' || name === 'path' ? tone.ink : name === 'drag' || name === 'four' ? tone.ochre : kindTone[name as UnitType];
      n.fill(c[0], c[1], c[2], name === 'empty' ? 120 : name === 'path' ? 170 : 230);
      marks.placed.add(n);
      marks.spots.push(n);
    }
  }
  marks.placed.opacity(slots.length || drag || line ? 255 : 0);
  // The selection (`unit-select.ts`): a small gilt ring at each one's feet; those a drag could merge with: rings in gilt
  // when four are there, else in ink.
  while (marks.rings.length < rings.length) {
    const ring = { node: new ShapeNode(), look: '' };
    marks.rings.push(ring);
    marks.placed.add(ring.node);
  }
  marks.rings.forEach((ring, i) => {
    const want = rings[i];
    if (!want) return void ring.node.opacity(0);
    const look = `${want.r}:${want.c.join()}:${want.alpha}`;
    if (ring.look !== look) {
      ring.look = look;
      ring.node.reset().appendCircle(0, 0, want.r, want.r / 2).fill(want.c[0], want.c[1], want.c[2], want.alpha);
    }
    const at = project(want.at.x, want.at.y);
    ring.node.translate(at.x, at.y).opacity(255);
  });
  if (rings.length) marks.placed.opacity(255);
  const unit = drag && drag.id >= 0 ? app.town.person(drag.id) : undefined;
  if (unit) {
    const from = project(unit.position.x, unit.position.y);
    marks.dragFrom.translate(from.x, from.y).opacity(255);
  } else marks.dragFrom.opacity(0);
  marks.dragTo.opacity(0);
}
