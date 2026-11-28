// Odin's marks lie on the ground under every figure, like the hover ring: his own gilt ring while he leads,
// the standard and a broken rust rim where a posted line holds, and the reach within which he can stake a building.
// A handful of fighters still get a ring each; a crowd gets none: eighty rings are noise.
import { SceneNode, ShapeNode } from '../../../../packages/native-renderer/src/paint';
import { appendTaperArc, groundRadii, tone } from '../../../../packages/native-renderer/src/combat-paint';
import { distance, project } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { bandMembers, stakeReach } from '../../../../packages/engine/src/odin-band';
import { Tool } from '../../../../packages/engine/src/game-tools';
import type { GameAppState } from './game-app-state';

/** Up to this many of the band have a ring each; a larger band is read as a crowd round Odin's own ring. */
const ringsUpTo = 8;
interface Marks {
  root: SceneNode;
  reach: ShapeNode;
  /** Odin's own ring, wider than a fighter's and gilt: where he is in a crowd. */
  odin: ShapeNode;
  standard: SceneNode;
  /** The ground a posted crowd holds: short rust strokes on its rim. */
  line: ShapeNode;
  lineReach: number;
  members: { node: ShapeNode; posted?: boolean }[];
}
const retained = new WeakMap<SceneNode, Marks>();
function build(): Marks {
  const root = new SceneNode(),
    reach = new ShapeNode(),
    standard = new SceneNode(),
    { rx, ry } = groundRadii(stakeReach),
    sand = tone.sand,
    ink = tone.ink,
    rust = tone.rust;
  // The reach: eight brush strokes round the rim.
  for (let i = 0; i < 8; i++)
    appendTaperArc(reach, rx, ry, (i * Math.PI) / 4 + 0.08, ((i + 1) * Math.PI) / 4 - 0.08, 3, 0.3, 0.3, 0.5);
  reach.fill(sand[0], sand[1], sand[2], 170);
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
  const line = new ShapeNode();
  root.add(reach).add(line).add(standard).add(own);
  return { root, reach, odin: own, standard, line, lineReach: -1, members: [] };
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
  marks.reach.translate(here.x, here.y).opacity(app.tool !== Tool.Select ? 255 : 0);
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
