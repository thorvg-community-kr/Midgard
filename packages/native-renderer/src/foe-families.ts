// The campaign's two new families (`campaign-steps.ts`, the experiment `steps`): the frost of the mountains (frost
// wolves, skeleton soldiers, frost giants, the frost giant lord and the skeleton king) and the fire of Muspell (fire
// wolves, armed and unarmed fire giants, the fire giant captain and Surtr). Their parts are Codex's traced sheets, cut and laid
// on rigs by `studies/foe-families/bake-parts.py` (`assets/foe-families.json`): wolves and the
// bosses on the monster rigs here, the upright ones on the tree child's modular rig (`foe-modular.ts`). Flat fills of
// palette tones.
import { MonsterRank } from '../../engine/src/combat-events';
import { Family, FoeBody, type FoeLook } from '../../engine/src/campaign-steps';
import { modularKind } from './foe-modular';
import { duskInk, mixTone, palette, type MaterialName } from '../../content/src/midgard-palette';
import { ShapeNode, type Rgb } from './paint';
import { humanoidClips, humanoidFigure } from './humanoid-rig';
import { quadrupedClips, quadrupedFigure } from './quadruped-rig';
import { PoseBank } from './rig-pose-bank';
import { RigSkin } from './rig-skin';
import type { MonsterKind } from './monster-look';
import type { BowPins } from './sprout-kind-wear';
import baked from './assets/foe-families.json';

export interface Fill {
  ink: string;
  loops: number[][][];
}
export type Parts = Record<string, Fill[]>;
/** An upright enemy on the tree child's bones, in its paper units: one near arm and one near leg, the far ones the
 * same art at the far joints. */
export interface Modular {
  top: number;
  scale: number;
  parts: Parts;
}
interface Boss {
  build: { hip: number; stance: number; neck: number };
  top: number;
  parts: Parts;
}
export interface Baked {
  frost: { wolf: { parts: Parts }; lord: Boss; king: Boss };
  fire: { wolf: { parts: Parts }; captain: Boss; surtr: Boss };
  modular: { frost: { soldier: Modular }; fire: { giant: Modular }; fireBowPins: BowPins; arms: Record<string, Fill[]> };
}
export const sheets = baked as unknown as Baked;

const toneOf = (ink: string): Rgb => {
  const [name, side] = ink.split('.') as [MaterialName, 'lit' | 'shade'];
  return palette[name][side];
};
/** A far limb is drawn a step darker: a lit tone takes its shade, a shade falls toward dusk. */
const farTone = (ink: string): Rgb => {
  const [name, side] = ink.split('.') as [MaterialName, 'lit' | 'shade'];
  return side === 'lit' ? palette[name].shade : (mixTone(palette[name].shade, duskInk, 0.3) as Rgb);
};
/** The fills of a part as paints: neighbouring loops of one ink are one shape. With `merged`, every loop of an ink is
 * one shape whatever lies between them (the order of first appearance): fewer shapes for a crowd. With `far`, all of it
 * is one shape in the part's darkest tone. */
export function paints(fills: readonly Fill[], { merged = false, far = false, scale = 1, dx = 0, dy = 0, soften = false } = {}): ShapeNode[] {
  const groups: { color: Rgb; loops: number[][][] }[] = [];
  for (const fill of fills) {
    const color = far ? farTone(fill.ink) : toneOf(fill.ink);
    const into = far ? groups[0] : merged ? groups.find((g) => g.color === color) : groups.at(-1)?.color === color ? groups.at(-1) : undefined;
    if (into) into.loops.push(...fill.loops);
    else groups.push({ color, loops: [...fill.loops] });
  }
  return groups.map(({ color, loops }) => {
    const shape = new ShapeNode().fill(color[0], color[1], color[2], 255);
    for (const loop of loops) {
      if (soften && loop.length > 5) {
        const points = scale === 1 && dx === 0 && dy === 0 ? loop : loop.map(([x, y]) => [dx + x * scale, dy + y * scale]);
        softenBossLoop(shape, points);
      }
      else loop.forEach(([x, y], i) => (i ? shape.lineTo(dx + x * scale, dy + y * scale) : shape.moveTo(dx + x * scale, dy + y * scale)));
      shape.close();
    }
    return shape;
  });
}

/** Round shallow nicks within the original trace. Sharp features and long planes stay at their original knots. */
function softenBossLoop(shape: ShapeNode, loop: number[][]): void {
  for (let i = 0; i < loop.length; i++) {
    const [x, y] = loop[i], [px, py] = loop[(i + loop.length - 1) % loop.length], [nx, ny] = loop[(i + 1) % loop.length];
    const inX = x - px, inY = y - py, outX = nx - x, outY = ny - y;
    const a = Math.hypot(inX, inY), b = Math.hypot(outX, outY);
    const small = Math.min(a, b), turn = (inX * outX + inY * outY) / (a * b);
    if (small < 0.06 || small > 2.2 || turn < .6 || turn > .99) {
      if (i) shape.lineTo(x, y);
      else shape.moveTo(x, y);
      continue;
    }
    const trim = Math.min(.18, small * .28), ux = inX / a * trim, uy = inY / a * trim, vx = outX / b * trim, vy = outY / b * trim;
    if (i) shape.lineTo(x - ux, y - uy);
    else shape.moveTo(x - ux, y - uy);
    shape.cubicTo(x - ux / 3, y - uy / 3, x + vx / 3, y + vy / 3, x + vx, y + vy);
  }
}
function wolfKind(family: Family): MonsterKind {
  const figure = quadrupedFigure(),
    parts = (family === Family.Frost ? sheets.frost : sheets.fire).wolf.parts;
  return {
    bank: new PoseBank(figure),
    top: 12,
    shadow: [9.5, 3.2],
    idle: quadrupedClips.idle,
    walk: quadrupedClips.run,
    fall: quadrupedClips.fall,
    pace: 13,
    dress(_id, rank) {
      const skin = new RigSkin(figure.skeleton),
        // A swarm of them reads by its backs: the far legs are left out and every part is a few flat shapes.
        swarm = rank === MonsterRank.Swarmer;
      if (!swarm) {
        skin.piece('leg.hl.1', ...paints(parts['leg.hl.1'], { far: true }));
        skin.piece('leg.fl.1', ...paints(parts['leg.fl.1'], { far: true }));
      }
      skin.piece('hips', ...paints(parts.hips, { merged: swarm }));
      skin.piece('leg.hr.1', ...paints(parts['leg.hr.1'], { merged: true, far: swarm }));
      skin.piece('chest', ...paints(parts.chest, { merged: swarm }));
      skin.piece('leg.fr.1', ...paints(parts['leg.fr.1'], { merged: true, far: swarm }));
      skin.piece('head', ...paints(parts.head, { merged: true }));
      return { skin, attack: quadrupedClips.bite };
    },
  };
}
function bossKind(family: Family, body: 'lord' | 'king' | 'captain' | 'surtr'): MonsterKind {
  const sheet = (family === Family.Frost ? (sheets.frost as unknown as Record<string, Boss>) : (sheets.fire as unknown as Record<string, Boss>))[body],
    { hip, stance, neck } = sheet.build,
    figure = humanoidFigure({
      hip, chest: hip + (neck - hip) * 0.5, neck, shoulder: stance, shoulderDrop: 1,
      upperArm: (neck - hip) * 0.3, forearm: (neck - hip) * 0.3, stance, knee: hip * 0.5, ankle: hip * 0.08,
    });
  return {
    bank: new PoseBank(figure),
    top: sheet.top,
    shadow: body === 'surtr' ? [16, 6] : [13, 5],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    fall: humanoidClips.fall,
    pace: 11,
    dress() {
      const skin = new RigSkin(figure.skeleton);
      skin.piece('leg.l.1', ...paints(sheet.parts['leg.l.1'], { merged: true, soften: true }));
      skin.piece('leg.r.1', ...paints(sheet.parts['leg.r.1'], { merged: true, soften: true }));
      skin.piece('spine', ...sheet.parts.mass.flatMap(fill => paints([fill], {
        // The warm edge and notches on Surtr's original sword are part of its silhouette.
        soften: body !== 'surtr' || (fill.ink !== 'fire.lit' && fill.ink !== 'sea.lit'),
      })));
      return { skin, attack: humanoidClips.slam };
    },
  };
}
const kinds = new Map<string, MonsterKind>();
/** The figure of a raider of a new family. */
export function familyKind(look: FoeLook): MonsterKind {
  // An upright one's held item changes how the tree child's clips move it: a kind for each.
  const key = `${look.family}:${look.body}:${look.body === FoeBody.Soldier ? look.arms : 0}`;
  let kind = kinds.get(key);
  if (!kind) {
    const { family, body } = look;
    kind =
      body === FoeBody.Wolf ? wolfKind(family)
        : body === FoeBody.Soldier || body === FoeBody.Giant ? modularKind(look)
          : bossKind(family, body === FoeBody.Lord ? 'lord' : body === FoeBody.King ? 'king' : body === FoeBody.Captain ? 'captain' : 'surtr');
    kinds.set(key, kind);
  }
  return kind;
}
/** True for a look drawn by this file rather than as Ymir's thought. */
export const ownFigure = (look: FoeLook | undefined): look is FoeLook => !!look && look.body !== FoeBody.Thought;
