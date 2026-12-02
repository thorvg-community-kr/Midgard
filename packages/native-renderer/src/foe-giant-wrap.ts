import { mixTone, palette } from '../../content/src/midgard-palette';
import { ShapeNode } from './paint';
import type { Skeleton } from './rig-skeleton';
import { SkinnedPath, type OutlinePoint } from './rig-skinned-path';
import type { RigSkin } from './rig-skin';

/** A short waist wrap with a curved overlap and a torn hem, based on Surtr's silhouette. */
export function rimeGiantWrap(): ShapeNode {
  const [r, g, b] = mixTone(palette.void.shade, palette.wood.shade, 0.48);
  const x = (offset: number) => offset * 8, y = (offset: number) => -20.7 + offset * 9.4;
  return new ShapeNode().fill(r, g, b, 255)
    .moveTo(x(-0.78), y(0.025))
    .cubicTo(x(-0.4), y(0.12), x(0.34), y(0.11), x(0.77), y(0))
    .cubicTo(x(0.8), y(0.38), x(0.93), y(0.68), x(1.035), y(0.88))
    .cubicTo(x(0.8), y(0.94), x(0.45), y(0.87), x(0.2), y(0.95))
    .lineTo(x(0.045), y(0.84))
    .cubicTo(x(-0.2), y(0.88), x(-0.4), y(1.0), x(-0.68), y(0.975))
    .lineTo(x(-0.82), y(0.89))
    .cubicTo(x(-0.91), y(0.91), x(-0.985), y(0.865), x(-1.02), y(0.83))
    .cubicTo(x(-0.93), y(0.58), x(-0.83), y(0.29), x(-0.78), y(0.025))
    .close();
}

/** The frost lord's wrap covers the kneeling hip while its belt follows the chest. */
export function dressLordWrap(skin: RigSkin): void {
  const belt = ['spine', .32] as const, side = ['spine', .12] as const;
  const leftHem = ['leg.l.1', .22] as const, rightHem = ['leg.r.1', .16] as const;
  const edge: OutlinePoint[] = [
    [-8.05, -23.15, 'hips', false, belt], [-5.65, -23.4, 'hips', false, belt], [0, -22.12, 'hips', false, belt],
    [6.78, -22.3, 'hips', false, belt], [8.28, -19.23, 'hips', false, side], [8.52, -16.9, 'hips', true],
    [6.9, -17.5, 'hips', true], [5.15, -14.5, 'hips', true, rightHem], [4.15, -15, 'hips', true, rightHem],
    [2.24, -12.03, 'hips', false, rightHem], [0, -9.66, 'hips', true], [-2.19, -11.78, 'hips', true, leftHem],
    [-4.35, -12.72, 'hips', false, leftHem], [-5.85, -13.45, 'hips', true, leftHem],
    [-6.95, -13.32, 'hips', true, leftHem], [-7.85, -14.75, 'hips', false, leftHem], [-8.75, -14.96, 'hips', true, leftHem],
    [-9.8, -17.75, 'hips'], [-8.9, -21.29, 'hips', false, side],
  ];
  skin.outline(palette.void.shade, new SkinnedPath(skin.skeleton, [edge]));
}

const fitted = {
  fire: { top: -74, waist: 21.5, hips: 39, hem: 41, drop: 42, ink: mixTone(palette.ash.shade, palette.void.shade, .26) },
  frost: { top: -73.5, waist: 21.2, hips: 39, hem: 40.75, drop: 41, ink: mixTone(palette.rimeCrest.shade, palette.void.shade, .64) },
  captain: { top: -22.1, waist: 9.5, hips: 12.75, hem: 14.2, drop: 17.05, ink: mixTone(palette.ash.shade, palette.void.shade, .26) },
};
type FittedWrap = keyof typeof fitted;
const patterns = new WeakMap<Skeleton, Map<FittedWrap, SkinnedPath>>();

/** Pin the waist to the torso. Let the hem follow the hips with a small pull from each thigh. */
export function dressGiantWrap(skin: RigSkin, style: FittedWrap): void {
  const { skeleton } = skin, { top, waist, hips, hem, drop, ink } = fitted[style];
  let wraps = patterns.get(skeleton);
  if (!wraps) patterns.set(skeleton, (wraps = new Map()));
  let path = wraps.get(style);
  if (!path) {
    const captain = style === 'captain';
    const belt = captain ? 'spine' : 'torso', bottom = captain ? 'hips' : 'hem';
    const left = captain ? 'leg.l.1' : 'near-leg', right = captain ? 'leg.r.1' : 'far-leg';
    const y = (portion: number) => top + portion * drop;
    const leftPull = [left, .2] as const, rightPull = [right, .2] as const;
    const waistEdge = captain ? ['hips', .34] as const : undefined;
    const edge: readonly OutlinePoint[] = [
      [-waist, top + .35, belt, false, waistEdge], [0, y(.078), belt], [waist, y(0), belt, false, waistEdge],
      [hips * .955, y(.19), 'hips'], [hips, y(.43), 'hips'],
      [hem, y(.86), bottom, false, rightPull], [hem * .56, y(.94), bottom, false, rightPull],
      [hem * .16, y(.97), bottom], [hem * .035, y(.9), bottom, true],
      [-hem * .47, y(.985), bottom, false, leftPull], [-hem, y(.875), bottom, false, leftPull],
      [-hips, y(.46), 'hips'], [-hips * .955, y(.2), 'hips'],
    ];
    wraps.set(style, (path = new SkinnedPath(skeleton, [edge])));
  }
  skin.outline(ink, path);
}
