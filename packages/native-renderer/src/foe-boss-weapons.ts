import { mixTone, palette, type Rgb } from '../../content/src/midgard-palette';
import { point } from '../../engine/src/geometry';
import { kingBone } from './foe-boss-limbs';
import { ShapeNode } from './paint';
import { capsules, fills, type RigSkin } from './rig-skin';
import { SkinnedPath } from './rig-skinned-path';
import { reachTurns, type BoneSpec, type RigPose, type Skeleton } from './rig-skeleton';
import type { RigClip } from './rig-clip';

type Point = readonly [number, number];
type Side = 'l' | 'r';
export type ArmedBoss = 'king' | 'captain';
export const bossWeapon = 'boss-weapon';
const sides = ['l', 'r'] as const;
const radians = Math.PI / 180;
const armLength = { king: { upper: 8.3, forearm: 7.2 }, captain: { upper: 9.7, forearm: 9.2 } };

interface WeaponPose {
  at: Point;
  turn: number;
  arc?: number;
}
interface WeaponRig {
  at: Point;
  carry?: Point;
  bearing: number;
  shoulders: Record<Side, Point>;
  grips: Partial<Record<Side, number>>;
  gather: WeaponPose;
  raise: WeaponPose;
  contact: WeaponPose;
  follow: WeaponPose;
}
const rigs: Record<ArmedBoss, WeaponRig> = {
  king: {
    at: [3.6, -18.8], carry: [5.7, -15.75], bearing: -26,
    shoulders: { l: [-6.45, -26.2], r: [4.9, -27.3] },
    grips: { l: -5.25, r: 5.15 },
    gather: { at: [10.9, -30.6], turn: -14, arc: 3.75 },
    raise: { at: [10.9, -35], turn: -28 },
    contact: { at: [9.15, -18.1], turn: 42, arc: 3.5 },
    follow: { at: [8.8, -17.1], turn: 50 },
  },
  captain: {
    at: [-8.1, -18.3], carry: [-7.5, -15.8], bearing: 9,
    shoulders: { l: [-8.1, -33.1], r: [7.75, -32.1] },
    grips: { l: 0 },
    gather: { at: [5.5, -24.5], turn: -31, arc: 1.8 },
    raise: { at: [3.05, -47.35], turn: -72, arc: 3.5 },
    contact: { at: [3.3, -20.6], turn: 13, arc: 3.5 },
    follow: { at: [3.6, -20.2], turn: 12 },
  },
};

const upper = (side: Side) => `boss-shoulder.${side}`;
const elbow = (side: Side) => `boss-elbow.${side}`;
const elbowOutline = (side: Side) => `boss-elbow-outline.${side}`;
export const bossHand = (side: Side) => `boss-hand.${side}`;
const pointOn = ([x, y]: Point, angle: number, along: number, across = 0): Point => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x + c * along - s * across, y + s * along + c * across];
};

export function bossGripPoint(body: ArmedBoss, side: Side): Point | undefined {
  const rig = rigs[body], grip = rig.grips[side];
  return grip === undefined ? undefined : pointOn(rig.at, rig.bearing * radians, grip);
}

export function bossWeaponJoints(body: ArmedBoss): BoneSpec[] {
  const { at, shoulders } = rigs[body], length = armLength[body];
  const limbs = sides.flatMap(side => {
    const [x, y] = shoulders[side], mid = y + length.upper;
    const bones = [
      { name: upper(side), parent: 'spine', x, y },
      { name: elbow(side), parent: upper(side), x, y: mid },
      { name: bossHand(side), parent: elbow(side), x, y: mid + length.forearm },
    ];
    if (body === 'captain') bones.push({ name: elbowOutline(side), parent: upper(side), x, y: mid });
    return bones;
  });
  return [{ name: bossWeapon, parent: 'spine', x: at[0], y: at[1] }, ...limbs];
}

function stroke(rig: WeaponRig, clip: RigClip, frame: number): WeaponPose {
  const contact = clip.markers.contact, raised = clip.markers.raised ?? contact - 5, follow = contact + 2;
  const carry: WeaponPose = { at: rig.carry ?? rig.at, turn: 0 };
  const keys = [
    [0, carry], [raised * 0.48, rig.gather], [raised, rig.raise],
    [contact, rig.contact], [follow, rig.follow], [clip.frames, carry],
  ] as const;
  let i = 1;
  while (i < keys.length - 1 && frame > keys[i][0]) i++;
  const [start, a] = keys[i - 1], [end, b] = keys[i];
  const t = Math.min(1, (frame - start) / (end - start));
  const hitting = end === contact, step = hitting ? t * t : t * t * (3 - 2 * t);
  const arc = (b.arc ?? 0) * Math.sin(Math.PI * step);
  return {
    at: [a.at[0] + (b.at[0] - a.at[0]) * step + arc, a.at[1] + (b.at[1] - a.at[1]) * step],
    turn: a.turn + (b.turn - a.turn) * step,
  };
}

/** The weapon moves first. Both of the king's wrists and the captain's gripping wrist follow its sockets. */
export function poseArmedBoss(skeleton: Skeleton, pose: RigPose, body: ArmedBoss, clip: RigClip, frame: number, attack: boolean, step: number): void {
  const rig = rigs[body];
  const draw = attack ? stroke(rig, clip, frame) : { at: rig.carry ?? rig.at, turn: 3 * step };
  const tool = skeleton.bone(bossWeapon), turn = draw.turn * radians, bearing = rig.bearing * radians + turn;
  pose.angle[tool] = turn;
  pose.shiftX[tool] = draw.at[0] - rig.at[0];
  pose.shiftY[tool] = draw.at[1] - rig.at[1];
  for (const side of sides) {
    const shoulder = rig.shoulders[side], grip = rig.grips[side];
    const wrist = grip === undefined
      ? pointOn(shoulder, (82 + step * 7 - (attack ? 14 * Math.sin(Math.PI * frame / clip.frames) : 0)) * radians, 18.65)
      : pointOn(draw.at, bearing, grip);
    // The king's lower hand wraps around the other side of the haft.
    const lowerGrip = body === 'king' && side === 'l';
    const flex = poseArm(skeleton, pose, side, wrist,
      grip === undefined ? undefined : bearing + (lowerGrip ? Math.PI : 0));
    if (body === 'captain') pose.angle[skeleton.bone(elbowOutline(side))] = flex * 0.5;
  }
}

function poseArm(skeleton: Skeleton, pose: RigPose, side: Side, wrist: Point, bearing?: number): number {
  const shoulder = skeleton.bone(upper(side)), joint = skeleton.bone(elbow(side)), hand = skeleton.bone(bossHand(side));
  const rest = (bone: number) => point(skeleton.restX[bone], skeleton.restY[bone]), root = rest(shoulder);
  const { first, second } = reachTurns([root, rest(joint), rest(hand)], root, point(...wrist), 1);
  pose.angle[shoulder] = first;
  pose.angle[joint] = second;
  if (bearing !== undefined) pose.angle[hand] = bearing - first - second;
  return second;
}

function armInk(body: ArmedBoss, side: Side): Rgb {
  if (body === 'king') return side === 'l' ? palette.bone.lit : palette.bone.shade;
  return side === 'l'
    ? mixTone(palette.ash.lit, palette.ink.shade, 0.34)
    : mixTone(palette.ash.shade, palette.ash.lit, 0.75);
}

export function dressKingArm(skin: RigSkin, side: Side): void {
  const [x, y] = rigs.king.shoulders[side], tone = armInk('king', side);
  const { upper: humerus, forearm } = armLength.king;
  skin.piece(upper(side), kingBone(mixTone(tone, palette.bone.shade, 0.18), x, y, humerus, 1.9, 1.55));
  skin.piece(elbow(side), kingBone(tone, x, y + humerus, forearm, 1.38, 1.2));
}

/** One outline crosses each elbow of the captain. The cuff overlaps its fist. */
export function dressCaptainArm(skin: RigSkin, side: Side): void {
  const { skeleton } = skin, [x, y] = rigs.captain.shoulders[side];
  const [root, hinge, cuff] = side === 'l' ? [3.45, 2.8, 2.25] : [3.1, 2.48, 1.98];
  const mid = y + armLength.captain.upper, wrist = mid + armLength.captain.forearm;
  skin.outline(armInk('captain', side), new SkinnedPath(skeleton, [[
    [x - root, y - .35, upper(side)], [x - root * .7, y - 2.85, upper(side)], [x, y - 3.55, upper(side)],
    [x + root * .7, y - 2.85, upper(side)], [x + root, y - .35, upper(side)],
    [x + hinge, mid, elbowOutline(side)], [x + cuff, wrist - 0.45, elbow(side)],
    [x - cuff, wrist - 0.45, elbow(side)], [x - hinge, mid, elbowOutline(side)],
  ]]));
}

export function bossFist(skeleton: Skeleton, body: ArmedBoss, side: Side): ShapeNode {
  const hand = skeleton.bone(bossHand(side)), x = skeleton.restX[hand], y = skeleton.restY[hand];
  const w = body === 'king' ? (side === 'l' ? 1.94 : 2.12) : (side === 'l' ? 2.72 : 2.3);
  return new ShapeNode().fill(...armInk(body, side), 255)
    .moveTo(x - w, y - w * 0.62)
    .cubicTo(x - w * 0.48, y - w * 1.08, x + w * 0.73, y - w * 1.14, x + w, y - w * 0.42)
    .cubicTo(x + w * 1.22, y + w * 0.19, x + w * 0.73, y + w * 0.86, x + w * 0.11, y + w)
    .cubicTo(x - w * 0.56, y + w * 1.04, x - w * 1.13, y + w * 0.5, x - w, y - w * 0.62)
    .close();
}

/** The shaft and head are mounted together on the same weapon joint. */
export function bossWeaponPaint(body: ArmedBoss, axeHead: readonly ShapeNode[]): ShapeNode[] {
  const { at, bearing } = rigs[body], place = (along: number, across = 0) => pointOn(at, bearing * radians, along, across);
  if (body === 'king') {
    const wood = mixTone(palette.wood.lit, palette.bone.shade, 0.58);
    return [capsules(2.45, wood, [...place(-15.35), ...place(15.45)]), ...axeHead];
  }
  const haft = capsules(2.7, palette.ash.shade, [...place(-4.5), ...place(24.5)]);
  const head = fills(palette.ash.shade, [
    [20.3, -3.5], [23.4, -5.7], [29.3, -5.7], [32.3, -3.4],
    [32.7, 3.3], [29.1, 5.5], [23.3, 5.0], [20.0, 2.8],
  ].map(([a, b]) => place(a, b)));
  const edge = fills(palette.fire.lit, [
    [20.3, -3.5], [23.4, -5.7], [29.3, -5.7], [32.3, -3.4], [31.6, -2.0], [20.7, -2.2],
  ].map(([a, b]) => place(a, b)));
  return [haft, head, edge];
}

export function captainChest(): ShapeNode[] {
  return [
    new ShapeNode().fill(...palette.ash.shade, 255)
      .moveTo(-11.7, -35.7)
      .cubicTo(-11.4, -40.5, -6.3, -44.3, -1.2, -44.25)
      .cubicTo(2.8, -44.35, 7.5, -42.0, 7.6, -37.75)
      .cubicTo(2.9, -33.55, -6.1, -32.0, -11.7, -35.7)
      .close(),
    new ShapeNode().fill(...palette.ash.shade, 255)
      .moveTo(-10.5, -35.4)
      .cubicTo(-7.9, -40.6, 5.4, -41.4, 10.1, -35.2)
      .cubicTo(13.1, -30.1, 8.8, -23.8, 6.5, -20.0)
      .cubicTo(7.5, -18.45, 7.8, -17.2, 6.85, -16.0)
      .cubicTo(3.2, -15.2, -4.35, -15.35, -7.3, -16.75)
      .cubicTo(-8.1, -18.05, -7.45, -19.55, -7.5, -21.1)
      .cubicTo(-9.6, -24.5, -13.1, -31.1, -10.5, -35.4)
      .close(),
    new ShapeNode().fill(...palette.ash.lit, 255)
      .moveTo(-9.0, -34.7)
      .cubicTo(-5.5, -40.0, 5.7, -39.4, 9.7, -34.8)
      .cubicTo(11.6, -29.7, 7.7, -23.7, 6.0, -20.2)
      .cubicTo(1.9, -19.15, -4.5, -19.6, -7.8, -21.1)
      .cubicTo(-9.5, -25.9, -11.9, -30.9, -9.0, -34.7)
      .close(),
  ];
}
