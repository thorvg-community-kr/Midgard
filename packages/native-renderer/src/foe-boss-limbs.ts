import { mixTone, palette } from '../../content/src/midgard-palette';
import { clamp } from '../../engine/src/numeric';
import { ShapeNode, type Rgb } from './paint';
import { SkinnedPath, type OutlinePoint } from './rig-skinned-path';
import { capsules, type RigSkin } from './rig-skin';
import type { BoneSpec } from './rig-skeleton';
import { humanoidClips } from './humanoid-rig';
import { clipShift, clipTurn, type RigClip } from './rig-clip';
import type { RigFigure } from './rig-figure';
import { plantedStep } from './planted-step';

export const armedBossFootGround = { l: 0, r: -1.35 } as const;
export const armedBossTravel = 7.2;
export const kingThighTrim = .75;
export const kingTravel = 6.35;
const baseWalk = humanoidClips.walk;
const samples = (value: (phase: number) => number) => Float32Array.from({ length: baseWalk.frames + 1 }, (_, frame) => value(frame / baseWalk.frames));
function bossFootstep(offset: number, support: number, center: number, height: number, travel: number) {
  const steps = Array.from({ length: baseWalk.frames + 1 }, (_, frame) =>
    plantedStep(frame / baseWalk.frames + offset, support, travel, height));
  return { shiftX: Float32Array.from(steps, ([x]) => x + center), shiftY: Float32Array.from(steps, ([, lift]) => -lift) };
}

function bossWalk(name: string, travel: number, hipDrop: number, nearLift: number, farLift: number): RigClip {
  return {
    ...baseWalk,
    name,
    planted: true,
    tracks: new Map([
      ...baseWalk.tracks,
      ['hips', { shiftY: samples(phase => hipDrop + .12 * Math.cos(phase * 2 * Math.PI) ** 2) }],
      ['step.l', bossFootstep(0, .625, -.12, nearLift, travel)],
      ['step.r', bossFootstep(.5, 7 / 12, .24, farLift, travel)],
    ]),
  };
}
export const armedBossWalk = bossWalk('armed boss walk', armedBossTravel, .65, .86, .68);
export const kingWalk = bossWalk('skeleton king walk', kingTravel, .5, .54, .46);

/** Knee and ankle rest points sit higher on the shorter limb. Lower the pelvis before planting the feet. */
export function lowerKingStance(clip: RigClip, unit: number): RigClip {
  const hips = clip.tracks.get('hips'), lower = kingThighTrim / unit;
  const shiftY = Float32Array.from({ length: clip.frames + 1 }, (_, at) => (hips?.shiftY?.[at] ?? 0) + lower);
  return { ...clip, tracks: new Map([...clip.tracks, ['hips', { ...hips, shiftY }]]) };
}

const legs = {
  lord: { thigh: 4.75, knee: 4.25, calf: 4.25, feet: { l: [3.15, 4.9], r: [3.4, 6.2] }, tone: palette.rimeCrest },
  captain: { thigh: 3.85, knee: 3.45, calf: 3.1, feet: { l: [3.55, 4.3], r: [3.1, 3.85] }, tone: palette.ash },
} as const;
const lordToeInset = .45;

/** A rigid bone with rounded ends over both joint pivots. */
export function kingBone(tone: Rgb, x: number, y: number, length: number, root: number, tip: number): ShapeNode {
  const end = y + length, waist = Math.min(root, tip) * 0.64;
  return new ShapeNode().fill(...tone, 255)
    .moveTo(x - root, y)
    .cubicTo(x - root, y - root * 1.12, x + root, y - root * 1.12, x + root, y)
    .cubicTo(x + waist, y + length * 0.42, x + waist, end - length * 0.34, x + tip, end)
    .cubicTo(x + tip, end + tip, x - tip, end + tip, x - tip, end)
    .cubicTo(x - waist, end - length * 0.34, x - waist, y + length * 0.42, x - root, y)
    .close();
}

export function dressKingLegs(skin: RigSkin): void {
  const { skeleton } = skin;
  // The wrap passes in front of the pelvis. Each femur meets it at a stationary hip socket.
  const left = skeleton.bone('leg.l.1'), right = skeleton.bone('leg.r.1'), hipY = skeleton.restY[left];
  skin.piece('hips',
    capsules(3.55, palette.bone.shade, [1.35, hipY - 1.15, skeleton.restX[right], hipY]),
    capsules(3.55, palette.bone.lit, [skeleton.restX[left], hipY, -1.35, hipY - 1.15]));
  for (const side of ['r', 'l'] as const) {
    const thigh = `leg.${side}.1`, shin = `leg.${side}.2`, foot = `foot.${side}`;
    const h = skeleton.bone(thigh), k = skeleton.bone(shin), f = skeleton.bone(foot);
    const x = skeleton.restX[h], hip = skeleton.restY[h], knee = skeleton.restY[k], ankle = skeleton.restY[f];
    const tone = side === 'r' ? palette.bone.shade : palette.bone.lit, toe = side === 'l' ? 4.45 : 3.65;
    const heel = side === 'l' ? 2.45 : 2.25;
    const sole = -kingThighTrim;
    skin.piece(thigh, kingBone(tone, x, hip, knee - hip, 2.5, 1.95));
    skin.piece(shin, kingBone(tone, x, knee, ankle - knee, 1.65, 1.45));
    skin.piece(foot, new ShapeNode().fill(...tone, 255)
      .moveTo(x - heel, sole)
      .cubicTo(x - heel - .4, sole - 1.16, x - heel + .3, ankle - 1.6, x - 0.5, ankle - 1.7)
      .cubicTo(x + 1.2, ankle - 1.75, x + 1.6, sole - 1.92, x + toe - 0.9, sole - 1.68)
      .cubicTo(x + toe, sole - 1.62, x + toe + 0.2, sole - 0.88, x + toe, sole)
      .close());
  }
}

/** Draw each leg and its foot as one contour with a level sole in standing poses. */
export function dressBossLegs(skin: RigSkin, body: keyof typeof legs): void {
  const { skeleton } = skin, style = legs[body], lord = body === 'lord';
  for (const side of ['r', 'l'] as const) {
    const thigh = `leg.${side}.1`, shin = `leg.${side}.2`, foot = `foot.${side}`, kneeOutline = `knee-outline.${side}`,
      x = skeleton.restX[skeleton.bone(thigh)], hip = skeleton.restY[skeleton.bone(thigh)],
      knee = skeleton.restY[skeleton.bone(shin)];
    const [heel, toe] = style.feet[side];
    const kneeling = lord && side === 'l';
    const calfFront = kneeling ? 3.7 : style.calf - .1, calfBack = kneeling ? 2.6 : style.calf - .15;
    // Blend the calf into the foot. Only the toe and heel come entirely with the roll.
    const footOutline: OutlinePoint[] = lord ? [
      [x + calfFront, -4.05, foot, false, [shin, .46]],
      [x + toe - (kneeling ? .62 : .15), -1.35, foot],
      [x + toe - lordToeInset, 0, foot, true], [x - heel, 0, foot, true],
      [x - heel - 0.12, -1.2, foot], [x - calfBack, -4.05, foot, false, [shin, .16]],
    ] : [
      [x + style.calf - .25, -4, foot], [x + style.calf - .12, -2.45, foot],
      [x + toe - .1, -1.05, foot], [x + toe - .38, 0, foot, true], [x - heel, 0, foot, true],
      [x - heel - .1, -1.05, foot], [x - style.calf + .08, -2.45, foot], [x - style.calf + .25, -4, foot],
    ];
    const knots: OutlinePoint[] = [
      [x - style.thigh, hip - 2.8, 'hips'], [x + style.thigh, hip - 2.8, 'hips'],
      [x + style.knee, knee - (lord ? .35 : 0), kneeOutline], ...footOutline,
      [x - style.knee + (lord ? 1.1 : 0), knee - (lord ? 1.7 : 0), kneeOutline],
    ];
    skin.outline(side === 'r' ? style.tone.shade : style.tone.lit, new SkinnedPath(skeleton, [knots]));
  }
}

export const lordArms: readonly BoneSpec[] = [
  { name: 'lord-arm.l', parent: 'spine', x: -9.25, y: -33.1 },
  { name: 'lord-arm.r', parent: 'spine', x: 9.35, y: -32.25 },
];

/** Step into a half-kneel and let both fists meet the ground together. */
export function lordSlam(base: RigClip, { skeleton, unit }: RigFigure): RigClip {
  const hip = -skeleton.restY[skeleton.bone('hips')], ankle = -skeleton.restY[skeleton.bone('foot.l')];
  const contact = base.markers.contact, raised = contact - 5, hold = contact + 2;
  const land = contact - 2, heelDown = hold + 4;
  const radians = Math.PI / 180, lean = 74.75, hipHeight = 10.1;
  const tracks = new Map(base.tracks);
  const phase = (frame: number, from: number, to: number) => clamp((frame - from) / (to - from), 0, 1);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const arc = (t: number) => 4 * t * (1 - t);
  const frames = (sample: (frame: number) => number) => Float32Array.from({ length: base.frames + 1 }, (_, i) => sample(i));
  const weight = frames(frame => phase(frame, raised, contact) ** 2 * (1 - ease(phase(frame, hold, base.frames))));
  const curve = (target: number, sample: (frame: number) => number) => frames(frame => {
    const rest = sample(frame);
    return rest + (target - rest) * weight[frame];
  });
  tracks.set('hips', {
    ...tracks.get('hips'),
    shiftX: curve(1.45 / unit, frame => clipShift(base, 'hips', frame).x),
    shiftY: curve((hip - hipHeight) / unit, frame => clipShift(base, 'hips', frame).y),
  });
  tracks.set('spine', { ...tracks.get('spine'), turn: curve(lean * radians, frame => clipTurn(base, 'spine', frame)) });
  // The shorter arm reaches farther forward. The angles place the painted fist curves at sole height.
  for (const [side, bearing, swing] of [['l', -20.05, .84], ['r', -77.25, .73]] as const) {
    tracks.set(`lord-arm.${side}`, { turn: curve((bearing - lean) * radians, frame => {
      const ease = Math.min(1, frame / 6, (base.frames - frame) / 6);
      return clipTurn(base, `arm.${side}.1`, frame) * swing * ease * ease * (3 - 2 * ease);
    }) });
  }
  const stepOut = frames(frame => phase(frame, raised, land));
  const stepBack = frames(frame => phase(frame, heelDown, base.frames));
  // The leading foot catches the body before the rear knee comes down.
  tracks.set('step.r', {
    shiftX: frames(frame => {
      const rest = clipShift(base, 'step.r', frame).x;
      return rest + (5.5 / unit - rest) * ease(stepOut[frame]) * (1 - ease(stepBack[frame]));
    }),
    shiftY: frames(frame => clipShift(base, 'step.r', frame).y -
      (1.55 * arc(stepOut[frame]) + .75 * arc(stepBack[frame])) / unit),
  });
  const kneel = frames(frame => ease(phase(frame, land, contact)) * (1 - ease(phase(frame, hold, heelDown))));
  const roll = frames(frame => Math.PI / 2 * kneel[frame]);
  const toe = legs.lord.feet.l[1] - lordToeInset;
  tracks.set('step.l', {
    shiftX: frames(frame => {
      const rest = clipShift(base, 'step.l', frame).x;
      return rest + (-2.3 / unit - rest) * kneel[frame];
    }),
    // Raise the ankle by the toe's downward travel as the heel rolls up.
    shiftY: frames(frame => clipShift(base, 'step.l', frame).y * (1 - kneel[frame]) -
      (toe * Math.sin(roll[frame]) + ankle * (Math.cos(roll[frame]) - 1) + .02 * kneel[frame]) / unit),
  });
  tracks.set('foot.l', { turn: roll });
  tracks.set('knee-outline.l', { turn: frames(frame => 10.75 * radians * kneel[frame]) });
  return { ...base, name: 'frost lord ground slam', markers: { ...base.markers, raised }, tracks };
}

/** The chest and collar share a closed silhouette that overlaps both shoulder pivots and the sash. */
export function lordTorso(): ShapeNode[] {
  return [
    new ShapeNode().fill(...palette.rimeCrest.shade, 255)
      .moveTo(-13.8, -32.8)
      .cubicTo(-12.4, -36.3, -6, -37.2, -2.5, -38.25)
      .cubicTo(1.2, -39.3, 6.3, -39.5, 9.2, -36.65)
      .cubicTo(11.6, -34.8, 12.1, -31.4, 11.1, -27.65)
      .cubicTo(10.1, -24.5, 7.2, -21.7, 7.4, -19.0)
      .cubicTo(2.7, -17.75, -6.3, -18.5, -8.85, -21.45)
      .cubicTo(-9.15, -25, -15.4, -29.45, -13.8, -32.8)
      .close(),
    new ShapeNode().fill(...palette.rimeCrest.lit, 255)
      .moveTo(-12.1, -32.7)
      .cubicTo(-10.35, -35.35, -6.25, -36.45, -3.15, -36.6)
      .cubicTo(-1.0, -33.8, 0.6, -31.0, 3.45, -29.05)
      .cubicTo(6.65, -27.5, 8.95, -25.15, 7.15, -22.3)
      .cubicTo(3.1, -21.85, -0.8, -22.1, -4.2, -23.1)
      .cubicTo(-5.6, -24.45, -5.25, -26.0, -3.85, -27.45)
      .cubicTo(-7.05, -28.4, -13.65, -27.7, -12.1, -32.7)
      .close(),
  ];
}

/** The right fist is foreshortened and moves with the arm's continuous outline. */
export function lordArm(side: 'l' | 'r'): ShapeNode[] {
  const { x, y } = lordArms[side === 'l' ? 0 : 1],
    { lit, shade } = palette.rimeCrest, near = side === 'l',
    tone: Rgb = near ? mixTone(shade, lit, 0.55) : shade;
  const hinge = near ? -2.4 : 1.45, fist = near ? -2.95 : 1.9, length = near ? 1 : 0.88,
    palm = near ? 1 : 0.8;
  const outline = new ShapeNode().fill(...tone, 255)
    .moveTo(x - 4.05, y)
    .cubicTo(x - 3.1, y - 3.8, x + 3.6, y - 4.6, x + 4.15, y + 0.2)
    .cubicTo(x + 4.8, y + 4.8, x + 4.1 + hinge, y + 8.5 * length, x + 3.75 + hinge, y + 12.25 * length)
    .cubicTo(x + 4.2 * palm + fist, y + 16.7 * length, x + 6.0 * palm + fist, y + 21.75 * length, x + fist, y + 23.4 * length)
    .cubicTo(x - 5.4 * palm + fist, y + 24.35 * length, x - 4.3 * palm + fist, y + 18.25 * length, x - 4 + hinge, y + 12.4 * length)
    .cubicTo(x - 4.2 + hinge, y + 7.75 * length, x - 5, y + 4.45, x - 4.05, y)
    .close();
  const light: Rgb = near ? lit : mixTone(shade, lit, 0.33);
  const plane = new ShapeNode().fill(...light, 255)
    .moveTo(x - 2.4, y + 1.2)
    .cubicTo(x - 1.05, y - 2.7, x + 2.75, y - 2.6, x + 3.15, y + 0.8)
    .cubicTo(x + 3.65, y + 5.65, x + 2.7 + hinge, y + 8.9 * length, x + 2.2 + hinge, y + 12.75 * length)
    .cubicTo(x + 4.05 * palm + fist, y + 17.15 * length, x + 4.55 * palm + fist, y + 20.2 * length, x + 1.4 + fist, y + 21.75 * length)
    .cubicTo(x - 1.75 * palm + fist, y + 19.9 * length, x - 1.1 + hinge, y + 15.7 * length, x - 1.7 + hinge, y + 12.05 * length)
    .cubicTo(x - 3.1, y + 7.2, x - 3.35, y + 4.15, x - 2.4, y + 1.2)
    .close();
  return [outline, plane];
}
