import { mixTone, palette } from '../../content/src/midgard-palette';
import { ShapeNode, type Command, type Rgb } from './paint';
import { SkinnedPath, type OutlinePoint } from './rig-skinned-path';
import type { RigSkin } from './rig-skin';
import { unitAnimationFps } from './unit-animation';

type Point = readonly [number, number];
type Cubic = readonly [number, number, number, number, number, number];
type Placement = (x: number, y: number) => Point;

/** Rest-pose sockets shared by the grip, blade, and sword effects. */
export const surtrBlade = {
  guard: { x: -11.09, y: -62.01 }, heel: { x: -10.4, y: -64.1 }, tip: { x: -23.16, y: -99.984 },
};
const { guard: bladeGuard, tip: bladeTip } = surtrBlade;
export const surtrBladeAngle = Math.atan2(bladeTip.y - bladeGuard.y, bladeTip.x - bladeGuard.x);

function axis(from: Point, to: Point): { place: Placement; length: number } {
  const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy);
  const x = dx / length, y = dy / length;
  return { length, place: (along, across) => [from[0] + along * x - across * y, from[1] + along * y + across * x] };
}

const swordAxis = axis([bladeGuard.x, bladeGuard.y], [bladeTip.x, bladeTip.y]);

/** A traveling flicker along the original fire silhouette. Its seam against the blade and its root at the guard stay fixed. */
export function surtrFlameMotion(flame: ShapeNode): (frame: number) => void {
  const vx = Math.cos(surtrBladeAngle), vy = Math.sin(surtrBladeAngle);
  const drawings = Array.from({ length: unitAnimationFps }, (_, frame) => {
    const phase = frame / unitAnimationFps * 2 * Math.PI;
    return flame.commands.map((command): Command => {
      const [verb, x, y] = command;
      if (verb !== 'M' && verb !== 'L') return command;
      const dx = x - bladeGuard.x, dy = y - bladeGuard.y,
        along = dx * vx + dy * vy, across = dy * vx - dx * vy,
        weight = Math.max(0, Math.min(1, (along - 2) / 6, (-across - 1.25) / 2.3));
      if (!weight) return command;
      const wave = phase - along * 0.32,
        drift = 1.6 * Math.cos(wave), lift = 1.8 * Math.sin(wave) + 0.55 * Math.sin(2 * phase - along * 0.16);
      const [px, py] = swordAxis.place(along + weight * drift, across - weight * lift);
      return [verb, Math.fround(px), Math.fround(py)];
    });
  });
  let shown = -1;
  return frame => {
    const index = (frame % drawings.length + drawings.length) % drawings.length;
    if (index === shown) return;
    flame.commands = drawings[index];
    flame.pathVersion++;
    flame.version++;
    shown = index;
  };
}

function plane(tone: Rgb, place: Placement, start: Point, ...curves: Cubic[]): ShapeNode {
  const shape = new ShapeNode().fill(...tone, 255).moveTo(...place(...start));
  for (const [x1, y1, x2, y2, x, y] of curves) shape.cubicTo(...place(x1, y1), ...place(x2, y2), ...place(x, y));
  return shape.close();
}

const armShade = mixTone(palette.ash.shade, palette.ash.lit, 0.55),
  farArmLight = mixTone(palette.ash.shade, palette.ash.lit, 0.91),
  nearArmLight = mixTone(palette.ash.lit, palette.ink.shade, 0.32),
  gripLeather = mixTone(palette.wood.lit, palette.wood.shade, 0.47);

function limb(from: Point, to: Point, root: number, end: number, light: Rgb): [ShapeNode, ShapeNode] {
  const { length, place } = axis(from, to);
  const profile = (ink: Rgb, fromWidth: number, toWidth: number, offset: number) =>
    plane(ink, (x, y) => place(x, y + offset), [0, -fromWidth],
      [length * 0.3, -fromWidth * 1.16, length * 0.72, -toWidth * 1.12, length, -toWidth],
      [length + toWidth * 0.56, -toWidth, length + toWidth, -toWidth * 0.56, length + toWidth, 0],
      [length + toWidth, toWidth * 0.56, length + toWidth * 0.56, toWidth, length, toWidth],
      [length * 0.7, toWidth * 1.03, length * 0.33, fromWidth, 0, fromWidth],
      [-fromWidth * 0.56, fromWidth, -fromWidth, fromWidth * 0.56, -fromWidth, 0],
      [-fromWidth, -fromWidth * 0.56, -fromWidth * 0.56, -fromWidth, 0, -fromWidth]);
  return [profile(armShade, root, end, 0), profile(light, root * 0.88, end * 0.88, -0.19)];
}

/** Both shoulders and elbows have the same proportions. */
export function surtrUpperArm(shoulder: Point, elbow: Point, far = false): ShapeNode[] {
  return limb(shoulder, elbow, 4.25, 3.35, far ? farArmLight : nearArmLight);
}

/** The handle runs under the hand, with the crossguard visible beside the knuckles. */
export function surtrSwordHilt(): ShapeNode[] {
  const { place } = swordAxis;
  const handle = plane(gripLeather, place, [-7.86, -0.83],
    [-5.12, -0.96, -2.48, -0.97, 0.19, -0.86],
    [0.55, -0.59, 0.55, 0.61, 0.19, 0.85],
    [-2.61, 0.95, -5.15, 0.86, -7.86, 0.82],
    [-8.17, 0.56, -8.19, -0.57, -7.86, -0.83]);
  const pommel = plane(palette.wood.shade, place, [-8.66, -1.39],
    [-8.22, -1.66, -7.35, -1.32, -7.07, -0.93],
    [-6.87, -0.35, -6.89, 0.51, -7.09, 0.99],
    [-7.41, 1.41, -8.22, 1.55, -8.68, 1.22],
    [-9.15, 0.75, -9.14, -0.85, -8.66, -1.39]);
  const guard = plane(palette.ash.shade, place, [0.32, -4.72],
    [0.87, -3.78, 1.26, -1.38, 1.14, 0.24],
    [1.05, 1.93, 0.98, 3.42, 0.68, 4.63],
    [0.26, 4.91, -0.57, 4.96, -0.93, 4.62],
    [-1.16, 3.24, -0.82, 1.44, -0.82, -0.12],
    [-0.77, -1.71, -1.13, -3.4, -1.11, -4.32],
    [-0.86, -4.72, -0.16, -4.87, 0.32, -4.72]);
  return [handle, pommel, guard];
}

const grippingHand: readonly Point[] = [
  [-1.65, -2.16], [-1.34, -0.88],
  [-1.65, 0.97], [-2.89, 2.24], [-4.78, 2.15],
];

/** Like the rime giant, the hand grows from the forearm's outline. The sword hand bends at the wrist. */
export function dressSurtrForearm(skin: RigSkin, elbow: Point, wrist: Point, forearm: string, grip?: string): void {
  const { length, place } = axis(elbow, wrist);
  const arm = (along: number, across: number): OutlinePoint => [...place(along, across), forearm];
  const hand: OutlinePoint[] = grip
    ? grippingHand.map(([along, across]) => [...swordAxis.place(along, across), grip])
    : [arm(length + 1.35, -2.87), arm(length + 3.47, -2.48), arm(length + 4.42, -1.14),
      arm(length + 4.38, 1.16), arm(length + 2.93, 2.64), arm(length + 0.85, 2.73)];
  const outline = [
    arm(-2.67, -1.73), arm(0, -3.35), arm(length * 0.55, -3.23), arm(length - 1.75, -2.72),
    ...hand,
    arm(length - 1.75, 2.71), arm(length * 0.55, 3.24), arm(0, 3.35), arm(-2.67, 1.73), arm(-3.31, 0),
  ];
  const light = grip ? farArmLight : nearArmLight;
  skin.outline(light, new SkinnedPath(skin.skeleton, [outline]));
  if (grip) {
    // A shallow fold on the guard side shows the thumb over the index finger.
    skin.piece(grip, plane(armShade, swordAxis.place, [-1.63, -0.91],
      [-1.94, -0.2, -2.94, -0.28, -3.43, -0.78],
      [-2.87, -0.56, -2.2, -0.62, -1.63, -0.91]));
  }
}
