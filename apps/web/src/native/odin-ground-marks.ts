// Odin's marks lie on the ground under every figure, like the hover ring: his own gilt ring while he leads,
// the standard and a broken rust rim where a posted line holds.
// A handful of fighters still get a ring each; a crowd gets none: eighty rings are noise.
import { SceneNode, ShapeNode } from '../../../../packages/native-renderer/src/paint';
import { appendTaperArc, groundRadii, tone } from '../../../../packages/native-renderer/src/combat-paint';
import { distance, project } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { bandMembers } from '../../../../packages/engine/src/odin-band';
import type { GameAppState } from './game-app-state';
import { slotsOf } from '../../../../packages/engine/src/night-roles';
import type { UnitType } from '../../../../packages/engine/src/unit-types';
import { formationOpen, paintingNow } from './formation-tool';
import { formationStrokes } from '../../../../packages/engine/src/formation-paint';
import type { Point } from '../../../../packages/engine/src/geometry';
import { kindColour } from '../../../../packages/engine/src/kind-colours';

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
  return { root, odin: own, standard, line, lineReach: -1, members: [], placed, spots: [], placedKey: '', dragFrom, dragTo };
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
/** How a formation's stroke is drawn: its band's width in world pixels (a tile is 64 across). */
const formationRules = { band: 30 };
/** A slot's mark: a small flat diamond lying on the ground, at `x`, `y` (world pixels). */
const diamond = (node: ShapeNode, x: number, y: number, r = 4) => node.moveTo(x - r, y).lineTo(x, y - r / 2).lineTo(x + r, y).lineTo(x, y + r / 2).close();
/**
 * The drawn formation (`formation-paint.ts`): each stroke as a faint flat band in its kind's own colour, drawn like a
 * road along the line (the user, 2026-12-01: "Make this placement a little translucent, with a different colour for each
 * unit [kind]."; 2026-12-02: "I said to draw the formation the way I draw roads, so why is it tile-shaped"), the stroke
 * being drawn a little stronger, and each unit's place a small diamond in its kind's shade. Shown only while the
 * formation tool is open and in the player's time; from "Begin the day" until the field is clear it is not drawn (the
 * user: "during battle make the formation not visible"), while the places still hold the units. Laid again only on a
 * change.
 */
function placedMarks(marks: Marks, app: GameAppState): void {
  const town = app.town,
    // Only while the tool is open (the user, 2026-12-02: "during battle make the formation not visible").
    shown = formationOpen(town as never),
    strokes = shown ? formationStrokes(town) : [],
    stroke = shown ? paintingNow(town as never) : null,
    slots = shown ? slotsOf(town) : [],
    key = strokes.map((s) => s.id).join(',') + (stroke ? `#${stroke.kind}:${stroke.points.length}` : '') +
      '@' + slots.map((s) => `${s.kind}${s.at.x.toFixed(2)},${s.at.y.toFixed(2)}`).join(' ');
  if (key !== marks.placedKey) {
    marks.placedKey = key;
    const nodes = new Map<string, ShapeNode>(), node = (name: string) => {
      let n = nodes.get(name);
      if (!n) nodes.set(name, (n = new ShapeNode()));
      return n;
    };
    const line = (n: ShapeNode, points: readonly Point[]) => {
      if (!points.length) return;
      const first = project(points[0].x, points[0].y);
      n.moveTo(first.x, first.y);
      // A stroke of one point is a dot: a short line round its point.
      if (points.length === 1) n.lineTo(first.x + 0.5, first.y);
      for (const q of points.slice(1)) {
        const at = project(q.x, q.y);
        n.lineTo(at.x, at.y);
      }
    };
    for (const s of strokes) line(node('sheet:' + s.kind), s.points);
    if (stroke) line(node('stroke:' + stroke.kind), stroke.points);
    for (const slot of slots) {
      const at = project(slot.at.x, slot.at.y);
      diamond(node('place:' + slot.kind), at.x, at.y);
    }
    for (const n of marks.spots) marks.placed.remove(n);
    marks.spots = [];
    for (const [name, n] of nodes) {
      const [part, kind] = name.split(':') as [string, UnitType],
        colour = kindColour(kind);
      if (part === 'place') n.fill(colour.shade[0], colour.shade[1], colour.shade[2], 230);
      // A band about a tile across, round at its ends and turns, one path a kind so its overlaps never darken twice.
      else n.strokeWidth(formationRules.band).strokeCap('round').strokeJoin('round').strokeFill(colour.lit[0], colour.lit[1], colour.lit[2], part === 'sheet' ? 95 : 140);
      marks.placed.add(n);
      marks.spots.push(n);
    }
  }
  marks.placed.opacity(strokes.length || stroke || slots.length ? 255 : 0);
  marks.dragFrom.opacity(0);
  marks.dragTo.opacity(0);
}
