// Frost and fire enemies, dressed on the wolf and humanoid rigs. The wolves, skeleton limbs and
// armory use the kit baked by studies/foe-families/bake-parts.py.
import { MonsterRank } from '../../engine/src/combat-events';
import { Family, FoeBody, type FoeLook } from '../../engine/src/campaign-steps';
import { cubicBossKind } from './foe-boss-art';
import { modularKind } from './foe-modular';
import { duskInk, mixTone, palette, type MaterialName } from '../../content/src/midgard-palette';
import { ShapeNode, type Rgb } from './paint';
import { quadrupedClips, quadrupedFigure } from './quadruped-rig';
import { PoseBank } from './rig-pose-bank';
import { RigSkin } from './rig-skin';
import type { MonsterKind } from './monster-look';
import baked from './assets/foe-families.json';

export interface Fill {
  ink: string;
  loops: number[][][];
}
export type Parts = Record<string, Fill[]>;
/** An upright enemy on the tree child's bones, in its paper units: one near arm and one near leg, the far ones the
 * same art at the far joints. */
export interface Modular {
  parts: Parts;
}
export interface Baked {
  frost: { wolf: { parts: Parts } };
  fire: { wolf: { parts: Parts } };
  modular: { frost: { soldier: Modular }; arms: Record<string, Fill[]> };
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
export function paints(fills: readonly Fill[], { merged = false, far = false, scale = 1, dx = 0, dy = 0 } = {}): ShapeNode[] {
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
      loop.forEach(([x, y], i) => (i ? shape.lineTo(dx + x * scale, dy + y * scale) : shape.moveTo(dx + x * scale, dy + y * scale)));
      shape.close();
    }
    return shape;
  });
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
type CampaignLook = FoeLook & { body: Exclude<FoeBody, FoeBody.Thought> };
const kinds = new Map<string, MonsterKind>();
/** The figure of a raider of a new family. */
export function familyKind(look: CampaignLook): MonsterKind {
  // An upright one's held item changes how the tree child's clips move it: a kind for each.
  const key = `${look.family}:${look.body}:${look.body === FoeBody.Soldier ? look.arms : 0}`;
  let kind = kinds.get(key);
  if (!kind) {
    const { family, body } = look;
    kind =
      body === FoeBody.Wolf ? wolfKind(family)
        : body === FoeBody.Soldier || body === FoeBody.Giant ? modularKind(look)
          : cubicBossKind(body);
    kinds.set(key, kind);
  }
  return kind;
}
/** True for a look drawn by this file rather than as Ymir's thought. */
export const ownFigure = (look: FoeLook | undefined): look is CampaignLook => !!look && look.body !== FoeBody.Thought;
