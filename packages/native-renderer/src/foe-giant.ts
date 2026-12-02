import { mixTone, palette } from '../../content/src/midgard-palette';
import { ShapeNode, type Matrix, type Rgb } from './paint';
import { SkinnedPath } from './rig-skinned-path';
import type { BoneSpec, RigFrame, Skeleton } from './rig-skeleton';
import { sproutBones, sproutFootY } from './sprout-modular-motion';

type Side = 'near' | 'far';
const sides = ['near', 'far'] as const;
const legs = sides.map(side => {
  const joint = sproutBones.bone(`${side}-leg`);
  const x = sproutBones.restX[joint], hip = sproutBones.restY[joint], knee = (hip + sproutFootY) / 2;
  return { side, joint, x, hip, knee };
});

/** The stride rig supplies the hip and foot targets. These joints carry the silhouette between them. */
export const giantLegBones: BoneSpec[] = legs.flatMap(({ side, x, knee }) => [
  { name: `${side}-knee`, x, y: knee },
  { name: `${side}-foot`, x, y: sproutFootY },
]);

export function giantLegMatrices(frame: RigFrame): Matrix[] {
  return legs.flatMap(({ joint, x, hip, knee }): Matrix[] => {
    const root = frame.joint(joint), foot = frame.carry(joint, x, sproutFootY);
    const dx = foot.x - root.x, dy = foot.y - root.y, span = Math.hypot(dx, dy);
    // A small forward fold takes up compression at the knee. The sole translates with its target.
    const fold = Math.min(6, Math.max(0, (sproutFootY - hip - span) * 0.65));
    const kx = (root.x + foot.x) / 2 + fold * dy / span, ky = (root.y + foot.y) / 2 - fold * dx / span;
    const turn = Math.atan2(-dx, dy) * 0.3, c = Math.cos(turn), s = Math.sin(turn);
    return [
      [c, -s, kx - c * x + s * knee, s, c, ky - s * x - c * knee, 0, 0, 1],
      [1, 0, foot.x - x, 0, 1, foot.y - sproutFootY, 0, 0, 1],
    ];
  });
}

/** A continuous outline tapers from the knee to the sole, with the calf shared by both joints. */
export function giantLegPaths(skeleton: Skeleton): readonly SkinnedPath[] {
  return legs.map(({ side, x, hip, knee }) => {
    const leg = `${side}-leg`, joint = `${side}-knee`, foot = `${side}-foot`;
    const width = side === 'near' ? 1 : .9;
    const edge = (dx: number) => x + dx * width;
    const calf = [foot, .54] as const;
    return new SkinnedPath(skeleton, [[
      [x - 16, hip - 8, leg], [x + 17, hip - 8, leg],
      [x + 12.5, knee, joint], [edge(11.75), -18.5, joint, false, calf], [edge(11.25), -4.5, foot],
      [edge(10.4), 0, foot, true], [edge(-9.5), 0, foot, true],
      [edge(-10.8), -4.5, foot], [edge(-11.65), -18.5, joint, false, calf],
      [x - 12.5, knee, joint],
    ]]);
  });
}

const giantMaterial = (frost: boolean) => frost ? palette.rimeCrest : palette.ash;
export const giantLimbTone = (frost: boolean, side: Side): Rgb =>
  side === 'far' ? giantMaterial(frost).shade : giantMaterial(frost).lit;
const armTone = (frost: boolean, side: Side): Rgb =>
  frost || side === 'far' ? giantLimbTone(frost, side) : mixTone(palette.ash.lit, palette.ink.shade, 0.4);

export function giantTorso(frost: boolean): ShapeNode[] {
  const { shade, lit } = giantMaterial(frost);
  const skin = mixTone(shade, lit, frost ? 0.69 : 0.77);
  const neck = sproutBones.bone('head');
  return [
    new ShapeNode().fill(...shade, 255)
      .moveTo(-31, -101)
      .cubicTo(-26, -114, -9, -117, 4, -112)
      .cubicTo(17, -116, 30, -108, 30, -97)
      .cubicTo(29, -85, 21, -75, 15, -65)
      .cubicTo(19, -60, 23, -55, 22, -51)
      .cubicTo(12, -47, -11, -47, -23, -52)
      .cubicTo(-22, -58, -14, -64, -15, -70)
      .cubicTo(-22, -80, -32, -88, -31, -101)
      .close(),
    new ShapeNode().appendCircle(sproutBones.restX[neck], sproutBones.restY[neck] - 2, 12, 17).fill(...shade, 255),
    new ShapeNode().fill(...skin, 255)
      .moveTo(-28, -100)
      .cubicTo(-22, -111, -8, -113, 4, -109)
      .cubicTo(15, -112, 26, -104, 26, -95)
      .cubicTo(25, -84, 19, -71, 14, -65)
      .cubicTo(4, -62, -7, -63, -15, -67)
      .cubicTo(-20, -78, -29, -88, -28, -100)
      .close(),
  ];
}

export function giantSleeve(frost: boolean, side: Side): ShapeNode {
  const joint = sproutBones.bone(`${side}-sleeve`);
  const x = sproutBones.restX[joint], y = sproutBones.restY[joint];
  return new ShapeNode().fill(...armTone(frost, side), 255)
    .moveTo(x - 13, y - 3)
    .cubicTo(x - 10, y - 14, x + 10, y - 13, x + 14, y - 3)
    .cubicTo(x + 16, y + 8, x + 10, y + 15, x + 11, y + 22)
    .cubicTo(x + 13, y + 31, x + 9, y + 37, x + 7, y + 40)
    .cubicTo(x + 1, y + 43, x - 7, y + 42, x - 9, y + 36)
    .cubicTo(x - 12, y + 27, x - 8, y + 22, x - 11, y + 15)
    .cubicTo(x - 14, y + 8, x - 16, y + 2, x - 13, y - 3)
    .close();
}

/** The independent fist rides the wrist and holds its size as the arm reaches or takes up a haft. */
export function giantFist(frost: boolean, side: Side): ShapeNode {
  const joint = sproutBones.bone(`${side}-hand`);
  const x = sproutBones.restX[joint], y = sproutBones.restY[joint];
  return new ShapeNode().fill(...armTone(frost, side), 255)
    .moveTo(x - 8, y - 7)
    .cubicTo(x - 3, y - 11, x + 5, y - 11, x + 8, y - 5)
    .cubicTo(x + 12, y - 2, x + 11, y + 6, x + 7, y + 8)
    .cubicTo(x + 3, y + 11, x - 6, y + 10, x - 9, y + 6)
    .cubicTo(x - 12, y + 2, x - 11, y - 3, x - 8, y - 7)
    .close();
}
