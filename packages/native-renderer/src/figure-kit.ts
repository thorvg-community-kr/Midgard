// The kit of parts people are assembled from: traced and hand-drawn contours by slot (studies/figure-kit),
// dyed with palette materials. A piece names the bone that carries it.
import kitData from './assets/figures/kit.json';
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import { SceneNode, ShapeNode, type Rgb } from './paint';
import type { HumanoidBuild } from './humanoid-rig';

type Contour = readonly (readonly number[])[];
export interface KitPiece {
  bone: string;
  pivot: readonly number[];
  layer: string;
  /** `role` is filled with the role's lit tone, `role.shade` with its shade tone. */
  inks: Readonly<Record<string, readonly Contour[]>>;
}
export interface KitPart {
  slot: string;
  pieces: readonly KitPiece[];
}
const kit = kitData as unknown as { build: HumanoidBuild; parts: Record<string, KitPart> };
/** The skeleton every person stands on, in figure units: feet at the origin, the neck 11 up. */
export const personBuild: HumanoidBuild = kit.build;
export const kitPartNames = Object.keys(kit.parts);
export function kitPart(name: string): KitPart {
  const part = kit.parts[name];
  if (!part) throw new Error(`The figure kit has no part '${name}'`);
  return part;
}
/** Roles of an ink that take a person's own dye; any other role is a palette material by name. */
export type Dyes = Partial<Record<string, MaterialName>>;
const eyeInk: Rgb = palette.void.shade;

function toneOf(ink: string, dyes: Dyes): Rgb {
  const [role, tone] = ink.split('.');
  if (role === 'eye') return eyeInk;
  const name = dyes[role] ?? (role as MaterialName),
    material = palette[name];
  if (!material) throw new Error(`The figure kit names an unknown material '${name}'`);
  return tone === 'shade' ? material.shade : material.lit;
}
export function inkShape(contours: readonly Contour[], color: Rgb): ShapeNode {
  const shape = new ShapeNode();
  for (const contour of contours) {
    shape.moveTo(contour[0][0], contour[0][1]);
    for (let i = 1; i < contour.length; i++) {
      const p = contour[i];
      if (p.length === 2) shape.lineTo(p[0], p[1]);
      else shape.cubicTo(p[0], p[1], p[2], p[3], p[4], p[5]);
    }
    shape.close();
  }
  return shape.fill(...color).fillRule('evenOdd');
}
/** One flat shape per ink of a piece, lit tone under its shade. */
export function pieceShapes(piece: KitPiece, dyes: Dyes): ShapeNode[] {
  return Object.entries(piece.inks).map(([ink, contours]) => inkShape(contours, toneOf(ink, dyes)));
}
/** A whole part as one scene, for parts whose pieces ride one bone. */
export function partScene(name: string, dyes: Dyes): SceneNode {
  const scene = new SceneNode();
  for (const piece of kitPart(name).pieces) for (const shape of pieceShapes(piece, dyes)) scene.add(shape);
  return scene;
}
