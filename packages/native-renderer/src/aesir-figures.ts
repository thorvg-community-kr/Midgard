// Companion heroes share the planted humanoid rig and are drawn from the same parts in the world and on cards.
import type { AesirId } from '../../engine/src/aesir';
import { aesirActionSeconds, aesirRules } from '../../engine/src/aesir-heroes';
import { point } from '../../engine/src/geometry';
import { duskInk, lit, mixTone, shade, type MaterialName } from '../../content/src/midgard-palette';
import {
  aesirAttire, aesirCape, aesirClothes, aesirHead, aesirMantle, aesirWeapon, gjallarhorn, heimdallMouth, hornMouthpiece,
  skadiBowTipX, skadiBowTipY, tyrShield,
} from './aesir-attire';
import { humanoidClips, humanoidFigure, type HumanoidBuild } from './humanoid-rig';
import { SceneNode, ShapeNode } from './paint';
import type { RigClip } from './rig-clip';
import type { RigFigure } from './rig-figure';
import { reachTurns, solveRig, type RigPose } from './rig-skeleton';
import { capsules, discs, RigSkin } from './rig-skin';
import { SkinnedPath } from './rig-skinned-path';

const build: HumanoidBuild = {
  hip: 8,
  chest: 12.4,
  neck: 17.6,
  shoulder: 3.7,
  shoulderDrop: 1,
  upperArm: 4.1,
  forearm: 3.9,
  stance: 1.9,
  knee: 4.2,
  ankle: 0.92,
  footGround: { l: -0.64 },
  extra: [
    { name: 'cape', parent: 'chest', x: -2.4, y: -17.9 },
    { name: 'hem', parent: 'hips', x: 0, y: -10.1 },
  ],
};

export interface AesirParts {
  id: AesirId;
  node: SceneNode;
  figure: RigFigure;
  skin: RigSkin;
  /** The weapon carried by the far hand. */
  held: SceneNode;
  bowstring?: ShapeNode;
  nockedArrow?: SceneNode;
  horn?: { raised: SceneNode; belted: SceneNode };
}
type Side = 'l' | 'r';

const limbTone = (material: MaterialName, far: boolean) =>
  far ? mixTone(shade(material), duskInk, 0.15) : lit(material);

function leg(skin: RigSkin, id: AesirId, side: Side): void {
  const fit = aesirAttire[id], { skeleton } = skin;
  const thigh = `leg.${side}.1`, shin = `leg.${side}.2`, foot = `foot.${side}`;
  const x = skeleton.restX[skeleton.bone(foot)], w = fit.legWidth * (side === 'r' ? 1 : 0.88);
  const bend = [shin, 0.44] as const, ankle = [foot, 0.58] as const;
  // One outline from the overlapping thigh to the sole. The ankle shares its weight with the foot.
  skin.outline(limbTone(fit.legs, side === 'l'), new SkinnedPath(skeleton, [[
    [x - w, -9.25, thigh], [x + w, -9.25, thigh],
    [x + w * 0.92, -4.2, thigh, false, bend], [x + w * 0.77, -1.65, shin, false, ankle],
    [x + w * 1.54, -0.85, foot], [x + w * 1.36, 0, foot, true], [x - w * 0.83, 0, foot, true],
    [x - w * 0.94, -1.6, shin, false, ankle], [x - w * 0.97, -4.2, thigh, false, bend],
  ]]));
}

function sleeve(skin: RigSkin, id: AesirId, side: Side): void {
  const fit = aesirAttire[id], { skeleton } = skin;
  const upper = `arm.${side}.1`, fore = `arm.${side}.2`;
  const x = skeleton.restX[skeleton.bone(upper)], w = fit.sleeveWidth;
  const hinge = [fore, 0.48] as const;
  const far = side === 'r';
  // A half tone between sleeve and body keeps the arm readable over the tunic.
  const nearTone = id === 'tyr'
    ? mixTone(lit(fit.sleeve), lit('iron'), 0.33)
    : mixTone(lit(fit.sleeve), shade(fit.sleeve), 0.28);
  skin.outline(far ? limbTone(fit.sleeve, true) : nearTone, new SkinnedPath(skeleton, [[
    [x - w, -17.33, upper], [x, -18.1, upper], [x + w, -17.33, upper],
    [x + w * 0.88, -12.5, upper, false, hinge],
    [x + w * 0.72, -9.36, fore], [x, -8.99, fore], [x - w * 0.72, -9.36, fore],
    [x - w * 0.88, -12.5, upper, false, hinge],
  ]]));
  skin.piece(fore, capsules(0.95, limbTone(fit.cuff, far), [x - w * 0.62, -9.54, x + w * 0.62, -9.54]));
}

function fist(skin: RigSkin, id: AesirId, side: Side): void {
  const joint = `hand.${side}`, bone = skin.skeleton.bone(joint);
  const x = skin.skeleton.restX[bone], y = skin.skeleton.restY[bone], w = id === 'thor' ? 1.33 : 1.14;
  const thumb = side === 'r' && (id === 'thor' || id === 'tyr' || id === 'heimdall' || id === 'freyr') ? 0.38 : 0;
  skin.piece(joint, new ShapeNode().fill(...limbTone(aesirAttire[id].skin, side === 'r'))
    .moveTo(x - w, y - 0.6)
    .cubicTo(x - 0.8, y - 1.4 - thumb, x + 0.78, y - 1.32, x + w, y - 0.35)
    .cubicTo(x + w + 0.2, y + 0.48, x + 0.73, y + 1.23, x - 0.08, y + 1.19)
    .cubicTo(x - 1, y + 1.2, x - w - 0.12, y + 0.42, x - w, y - 0.6).close());
}

/** Mjölnir in flight, centred on the head so it can turn as it travels. */
export const aesirFlyingHammer = (): SceneNode => new SceneNode().add(aesirWeapon('thor').translate(0, 4.3));

export function aesirParts(id: AesirId): AesirParts {
  const figure = humanoidFigure(build), skin = new RigSkin(figure.skeleton);
  const node = new SceneNode().add(discs([0, 0, 0, 90], [0, 0.2, 7.2, 2.6])).add(skin.node);
  const { skeleton } = figure, hand = skeleton.bone('hand.r');
  const weapon = aesirWeapon(id).translate(skeleton.restX[hand], skeleton.restY[hand]);
  const held = new SceneNode().add(weapon);
  const bowstring = id === 'skadi' ? new ShapeNode().strokeWidth(0.28).strokeFill(...lit('bone')).strokeCap('round') : undefined;
  const nockedArrow = bowstring ? new SceneNode()
    .add(new ShapeNode().fill(...shade('wood')).appendRect(0, -0.19, 8.7, 0.38))
    .add(new ShapeNode().fill(...lit('iron')).moveTo(8.4, -0.58).lineTo(9.67, 0).lineTo(8.4, 0.58).close())
    .opacity(0) : undefined;
  if (bowstring && nockedArrow) weapon.add(bowstring).add(nockedArrow);
  const horn = id === 'heimdall' ? {
    raised: new SceneNode().add(gjallarhorn().translate(skeleton.restX[hand], skeleton.restY[hand])).opacity(0),
    belted: new SceneNode().add(gjallarhorn().transform([0.47, -0.57, -2.25, 0.57, 0.47, -8.85, 0, 0, 1])),
  } : undefined;

  // The .r arm reaches toward +x on the far side of the torso. The .l arm is nearest the camera.
  aesirCape(skin, id);
  sleeve(skin, id, 'r');
  if (!bowstring) {
    skin.piece('hand.r', held);
    if (horn) skin.piece('hand.r', horn.raised);
    fist(skin, id, 'r');
  }
  leg(skin, id, 'l');
  leg(skin, id, 'r');
  aesirClothes(skin, id);
  if (horn) skin.piece('hips', horn.belted);
  sleeve(skin, id, 'l');
  aesirMantle(skin, id);
  aesirHead(skin, id);
  if (bowstring) {
    // The bow and its grip read in front of the coat, as on a tree child's rig.
    skin.piece('hand.r', held);
    fist(skin, id, 'r');
  }
  // The shield covers Týr's near forearm below the elbow and rides it through both facings.
  if (id === 'tyr') skin.piece('arm.l.2', tyrShield(-4.8, -10.9));
  else fist(skin, id, 'l');
  return { id, node, figure, skin, held, bowstring, nockedArrow, horn };
}

export enum AesirPose {
  Idle,
  Walk,
  Run,
  Strike,
  Call,
}
export const aesirPoseSpan = aesirActionSeconds;
const clips = humanoidClips;
const actions: Record<AesirId, { strike: RigClip; call: RigClip }> = {
  thor: { strike: clips.chop, call: clips.shout },
  loki: { strike: clips.thrust, call: clips.offer },
  freyja: { strike: clips.offer, call: clips.offer },
  tyr: { strike: clips.slash, call: clips.slash },
  heimdall: { strike: clips.slash, call: clips.shout },
  skadi: { strike: clips.brace, call: clips.brace },
  freyr: { strike: clips.thrust, call: clips.offer },
};
const carrying = {
  thor: { upper: -0.16, fore: -0.27, grip: 0.78, runGrip: 1.15, steadiness: 0.44, cape: 0.24 },
  loki: { upper: -0.26, fore: -0.25, grip: -0.37, runGrip: -0.66, steadiness: 0.34, cape: 0.37 },
  freyja: { upper: -0.33, fore: -0.3, grip: 0.18, runGrip: 0.18, steadiness: 0.94, cape: 0.15 },
  tyr: { upper: -0.24, fore: -0.29, grip: 1.02, runGrip: 1.29, steadiness: 0.63, cape: 0.2 },
  heimdall: { upper: -0.22, fore: -0.3, grip: 0.98, runGrip: 1.24, steadiness: 0.64, cape: 0.22 },
  skadi: { upper: -0.26, fore: -0.28, grip: 0.12, runGrip: 0.26, steadiness: 0.90, cape: 0.25 },
  freyr: { upper: -0.31, fore: -0.29, grip: 0.35, runGrip: 0.66, steadiness: 0.85, cape: 0.26 },
};
const attackGrip: Partial<Record<AesirId, readonly [number, number]>> = {
  thor: [0.76, 2.09],
  loki: [-0.65, -1.48],
  tyr: [0.99, 1.86],
  heimdall: [0.93, 1.83],
  freyr: [1.05, 1.56],
};
const mix = (from: number, to: number, u: number) => from + (to - from) * u;
const progress = (t: number) => Math.max(0, Math.min(1, t));
const smooth = (t: number) => {
  const u = progress(t);
  return u * u * (3 - 2 * u);
};
const impactPhase = 0.22;

/** Combat starts the pose when the engine hits or casts. Read its contact early, then play out the recovery. */
function actionFrame(clip: RigClip, t: number, span: number): number {
  const hit = clip.markers.contact;
  if (hit === undefined) return clip.frames * progress(t / span);
  const accent = span * impactPhase;
  return t < accent
    ? mix(Math.max(0, hit - 9), hit, progress(t / accent))
    : mix(hit, clip.frames, progress((t - accent) / (span - accent)));
}

function followThrough(parts: AesirParts, pose: AesirPose, clock: number, t: number, p: RigPose): void {
  const { id, figure: { skeleton, frame } } = parts;
  const look = carrying[id], running = pose === AesirPose.Run, travelling = running || pose === AesirPose.Walk;
  const acting = pose === AesirPose.Strike || pose === AesirPose.Call;
  const stride = travelling ? t * 2 * Math.PI / (running ? clips.run.frames : clips.walk.frames) : 0;
  const span = pose === AesirPose.Strike ? aesirPoseSpan.strike : aesirPoseSpan.call;
  const phase = progress(t / span);
  const gesture = acting ? Math.sin(Math.PI * phase) : 0;
  p.angle[skeleton.bone('cape')] = travelling
    ? look.cape * ((running ? 0.87 : 0.46) + 0.22 * Math.sin(stride - 0.8))
    : 0.016 * Math.sin(clock * 2.6) + 0.17 * gesture;
  p.angle[skeleton.bone('hem')] = travelling ? 0.115 * Math.sin(stride - 0.6) : 0.08 * gesture;

  const upper = skeleton.bone('arm.r.1'), fore = skeleton.bone('arm.r.2'), grip = skeleton.bone('hand.r');
  if (id === 'tyr') {
    const arm = skeleton.bone('arm.l.1'), elbow = skeleton.bone('arm.l.2');
    p.angle[arm] = mix(p.angle[arm], -0.1, 0.82);
    p.angle[elbow] = mix(p.angle[elbow], -0.25, 0.8);
  }
  const castingFire = id === 'loki' && pose === AesirPose.Call;
  if (!acting || castingFire || (id === 'freyr' && pose === AesirPose.Call)) {
    p.angle[upper] = mix(p.angle[upper], look.upper, look.steadiness);
    p.angle[fore] = mix(p.angle[fore], look.fore, look.steadiness);
  }
  if (id === 'freyja' && travelling) {
    p.shiftY[skeleton.bone('hem')] -= running ? 0.36 : 0.18;
    for (const side of ['l', 'r']) {
      p.angle[skeleton.bone(`leg.${side}.1`)] *= 0.65;
      p.angle[skeleton.bone(`leg.${side}.2`)] *= 0.7;
    }
  }
  // Turn the prop about the grip. The blade or hammer head leads the motion past the wrist at contact.
  let angle = running ? look.runGrip : look.grip;
  const attack = attackGrip[id];
  if (id === 'freyja') angle = look.grip + gesture * 0.44;
  else if (attack && (pose === AesirPose.Strike || (id === 'tyr' && pose === AesirPose.Call))) {
    const [raised, impact] = attack;
    angle = phase < impactPhase
      ? mix(raised, impact, phase / impactPhase)
      : mix(impact, look.grip, (phase - impactPhase) / (1 - impactPhase));
  } else if (id === 'thor' && pose === AesirPose.Call) {
    angle = look.grip - 0.62 * gesture;
  } else if (id === 'heimdall' && pose === AesirPose.Call) {
    const raised = smooth(t / 0.09) * (1 - smooth((t - 0.52) / 0.28));
    const turn = 0.25, c = Math.cos(turn), s = Math.sin(turn);
    solveRig(skeleton, p, frame);
    const mouth = frame.carry(skeleton.bone('head'), heimdallMouth.x, heimdallMouth.y),
      wrist = point(mouth.x - c * hornMouthpiece.x + s * hornMouthpiece.y, mouth.y - s * hornMouthpiece.x - c * hornMouthpiece.y),
      rest = (bone: number) => point(skeleton.restX[bone], skeleton.restY[bone]),
      reach = reachTurns([rest(upper), rest(fore), rest(grip)], frame.joint(upper), wrist, 1, frame.turn[skeleton.parents[upper]]);
    p.angle[upper] = mix(look.upper, reach.first, raised);
    p.angle[fore] = mix(look.fore, reach.second, raised);
    angle = mix(-0.95, turn, raised);
  } else if (id === 'skadi' && acting) {
    const raised = smooth(t / 0.15) * smooth((span - t) / 0.16);
    p.angle[upper] = mix(look.upper, -1.49, raised);
    p.angle[fore] = mix(look.fore, -0.14, raised);
    p.angle[skeleton.bone('arm.l.1')] = mix(-0.12, -1.12, raised);
    p.angle[skeleton.bone('arm.l.2')] = mix(-0.22, -0.98, raised);
    angle = mix(look.grip, 0.01, raised);
  }
  let parentTurn = 0;
  for (let bone = fore; bone >= 0; bone = skeleton.parents[bone])
    parentTurn += Math.max(skeleton.min[bone], Math.min(skeleton.max[bone], p.angle[bone]));
  p.angle[grip] = angle - parentTurn;
}

/** In the draw, the string meets the other hand in the bow's coordinates. */
function poseBowstring(parts: AesirParts, drawing: boolean): void {
  const { bowstring, nockedArrow, figure: { frame, skeleton } } = parts;
  if (!bowstring || !nockedArrow) return;
  let x = skadiBowTipX, y = 0;
  if (drawing) {
    const grip = skeleton.bone('hand.r'), nock = skeleton.bone('hand.l'),
      [a, b, , c, d] = frame.matrix(grip),
      dx = frame.jointX[nock] - frame.jointX[grip], dy = frame.jointY[nock] - frame.jointY[grip],
      det = a * d - b * c;
    x = (d * dx - b * dy) / det;
    y = (a * dy - c * dx) / det;
    const turn = Math.atan2(-y, 0.62 - x), cos = Math.cos(turn), sin = Math.sin(turn);
    nockedArrow.transform([cos, -sin, x, sin, cos, y, 0, 0, 1]);
  }
  nockedArrow.opacity(drawing ? 255 : 0);
  bowstring.reset().moveTo(skadiBowTipX, -skadiBowTipY).lineTo(x, y).lineTo(skadiBowTipX, skadiBowTipY);
}

/** Plays the existing 24 fps world rig poses with an attached garment hem and cape. */
export function poseAesir(parts: AesirParts, pose: AesirPose, t: number, clock: number, elapsed: number): void {
  const { id, figure } = parts;
  const follow = (p: RigPose) => followThrough(parts, pose, clock, t, p);
  switch (pose) {
    case AesirPose.Walk: figure.play(clips.walk, t, elapsed, 0.14, follow); break;
    case AesirPose.Run: figure.play(clips.run, t, elapsed, 0.14, follow); break;
    case AesirPose.Strike:
    case AesirPose.Call: {
      const move = pose === AesirPose.Strike ? 'strike' : 'call', clip = actions[id][move];
      figure.play(clip, actionFrame(clip, t, aesirPoseSpan[move]), elapsed, 0.075, follow);
      break;
    }
    default: figure.play(clips.idle, clock * 30, elapsed, 0.22, follow);
  }
  parts.skin.pose(Array.from({ length: figure.skeleton.count }, (_, bone) => figure.frame.matrix(bone)));
  if (parts.horn) {
    const playing = pose === AesirPose.Call;
    parts.horn.raised.opacity(playing ? 255 : 0);
    parts.horn.belted.opacity(playing ? 0 : 255);
    parts.held.opacity(playing ? 0 : 255);
  }
  poseBowstring(parts, (pose === AesirPose.Strike || pose === AesirPose.Call) && t > 0.08 && t < aesirRules.skadi.draw);
}
