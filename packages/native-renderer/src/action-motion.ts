// Blows in a fight and at work: a gathered wind-up, a quick strike on the simulation's contact, a settle.
import { lerp, point, type Point } from '../../engine/src/geometry';
import type { AbilityId } from '../../engine/src/combat-events';
import { humanoidClips } from './humanoid-rig';
import { handOf, poseArm, reachArm, type ArmRig } from './person-arm';
import { clipShift, clipTurn, type RigClip } from './rig-clip';
import type { Matrix, ShapeNode } from './paint';
import { poseBow, swordPoint, type HeldTool } from './person-equipment';
import { intoBody, plant, type PersonParts } from './person-figure';
import { ensureWorkProps } from './work-motion';

export const strikePhase = 0.52 / 0.7;
export interface ActionPose {
  /** Shoulder turn of the tool arm: 0 hangs, negative swings it forward and up. */
  upper: number;
  elbow: number;
  /** Where the tool points: 0 level ahead, negative up, positive down. */
  direction: number;
  crouch: number;
  lift: number;
  /** Positive leans the body toward the target. */
  lean: number;
  forward: number;
  /** Positive bows the head toward the target. */
  nod: number;
}
type Key = ActionPose & { at: number };
const smooth = (t: number) => t * t * (3 - 2 * t);
const key = (
  at: number,
  upper: number,
  elbow: number,
  direction: number,
  lean = 0,
  forward = 0,
  crouch = 0,
  nod = 0,
  lift = 0,
): Key => ({ at, upper, elbow, direction, lean, forward, crouch, nod, lift });
/** Blends the keys around `phase`; the key at `strike` is reached by accelerating into it. */
function blend(keys: readonly Key[], phase: number, strike: number): ActionPose {
  let next = 1;
  while (next < keys.length - 1 && phase > keys[next].at) ++next;
  const from = keys[next - 1],
    to = keys[next],
    t = Math.max(0, Math.min(1, (phase - from.at) / (to.at - from.at))),
    eased = next === strike ? t * t * t : next === strike + 1 ? 1 - (1 - t) * (1 - t) : smooth(t),
    mix = (name: keyof ActionPose) => from[name] + (to[name] - from[name]) * eased;
  return {
    upper: mix('upper'),
    elbow: mix('elbow'),
    direction: mix('direction'),
    crouch: mix('crouch'),
    lift: mix('lift'),
    lean: mix('lean'),
    forward: mix('forward'),
    nod: mix('nod'),
  };
}
export const toolRestAngle = Math.atan2(-8, 6);
const apply = (m: Matrix, p: Point): Point =>
  point(m[0] * p.x + m[1] * p.y + m[2], m[3] * p.x + m[4] * p.y + m[5]);
/** A point up the shaft from the tool hand, in body space, once that arm is posed. */
function shaft(rig: ArmRig, reach: number, gripTurn = 0): Point {
  const grip = point(
    rig.wrist.x + Math.cos(toolRestAngle + gripTurn) * reach,
    rig.wrist.y + Math.sin(toolRestAngle + gripTurn) * reach,
  );
  return apply(rig.forearm!.matrix, apply(rig.hand!.matrix, grip));
}
const twoHanded = (tool: HeldTool | null): boolean =>
  tool === 'axe' || tool === 'pickaxe' || tool === 'hoe' || tool === 'shovel' || tool === 'spear';
/** How far a crouch of the old unit height drops the hips. */
const crouchDrop = 9;
/** Sets the trunk over feet that stay where they stand, the leading foot stepping into the blow. */
export function stand(
  parts: PersonParts,
  pose: Pick<ActionPose, 'lean' | 'forward' | 'crouch' | 'lift' | 'nod'> | ActionPose,
  spread: number,
  step = 0,
): void {
  parts.nod = pose.nod;
  // The knees fold as the hips drop and the trunk bends at the hip: nothing is sheared or squashed.
  plant(parts, {
    lean: pose.lean,
    forward: pose.forward,
    sink: pose.crouch * crouchDrop,
    lift: pose.lift,
    feet: [-spread, spread + step],
  });
}
/** Swings the held tool along a pose; the other hand takes the shaft when the tool needs two. */
export function swing(
  parts: PersonParts,
  tool: HeldTool,
  pose: ActionPose,
  steady: Point | null,
  gripTurn = 0,
): void {
  const arm = parts.arms[1],
    other = parts.arms[0];
  if (gripTurn && parts[tool]) {
    // Grip the handle crosswise. The wrist only flexes through the small remainder of the stroke.
    const c = Math.cos(gripTurn),
      s = Math.sin(gripTurn),
      { x, y } = arm.wrist;
    parts.workGrip = parts[tool]!.transform([c, -s, x - c * x + s * y, s, c, y - s * x - c * y, 0, 0, 1]);
  }
  // The arm turns with the trunk now, so the lean comes off the wrist to keep the tool where the pose aims it.
  poseArm(arm, pose.upper, pose.elbow, pose.direction - pose.lean - toolRestAngle - pose.upper - pose.elbow - gripTurn);
  if (!other.free) poseArm(other);
  else if (twoHanded(tool)) {
    // The second hand keeps the shaft only below the chin; raised past it, it waits at the chest.
    const grip = shaft(arm, 2.6, gripTurn),
      chest = parts.neck.y + 1.4;
    reachArm(other, grip.y < chest ? point(Math.min(grip.x, 2.4), chest) : grip, 1, 0, 0);
  } else if (steady) reachArm(other, steady, 1, 0, 0);
  // A free hand swings back against the blow.
  else poseArm(other, -0.35 + pose.lean * 3 - pose.lift * 0.3, -0.5 - pose.crouch * 2, 0.1);
}

/**
 * Poses a resident from a shared humanoid clip: the same joint angles that move a goblin or a draugr.
 * The body leans and sinks over planted feet, both arms take the clip's shoulder and elbow turns,
 * and the tool points where the clip aims it.
 */
export function poseFromClip(parts: PersonParts, clip: RigClip, frame: number, tool: HeldTool | null): void {
  const turn = (bone: string) => clipTurn(clip, bone, frame),
    hips = clipShift(clip, 'hips', frame),
    stepLeft = clipShift(clip, 'step.l', frame),
    stepRight = clipShift(clip, 'step.r', frame),
    lean = turn('spine') + turn('chest'),
    upper = turn('arm.r.1'),
    elbow = turn('arm.r.2'),
    direction = toolRestAngle + lean + upper + elbow + turn('hand.r'),
    pose: ActionPose = {
      upper,
      elbow,
      direction,
      crouch: Math.max(0, hips.y) / Math.max(1, -parts.neck.y),
      lift: Math.max(0, -hips.y),
      lean,
      forward: hips.x,
      nod: turn('head'),
    },
    other = parts.arms[0];
  // Set the trunk first: the arms ride it, and the second hand reaches in its frame.
  stand(parts, pose, -stepLeft.x, stepRight.x + stepLeft.x);
  poseArm(parts.arms[1], upper, elbow, turn('hand.r'));
  if (!other.free) poseArm(other);
  else if (twoHanded(tool)) {
    // The second hand keeps the shaft only below the chin; raised past it, it waits at the chest.
    const grip = shaft(parts.arms[1], 2.6),
      chest = parts.neck.y + 1.4;
    reachArm(other, grip.y < chest ? point(Math.min(grip.x, 2.4), chest) : grip, 1, 0, 0);
  } else poseArm(other, turn('arm.l.1'), turn('arm.l.2'), turn('hand.l'));
  const shadow = 1 - pose.lift * 0.045;
  parts.shadow?.transform([shadow, 0, 0, 0, shadow, 0, 0, 0, 1]);
}
/** The shared blow a tool is swung with: heavy two-handed tools chop, bare hands punch, the rest cut. */
const blowOf = (tool: HeldTool | null): RigClip =>
  !tool
    ? humanoidClips.punch
    : tool === 'spear'
      ? humanoidClips.thrust
      : twoHanded(tool)
        ? humanoidClips.chop
        : humanoidClips.slash;

/** Draws and looses the bow along `phase` of a shot; `raise` tips the shot upward, in radians, for a volley. */
function shootBow(parts: PersonParts, phase: number, raise: number): void {
  const draw =
    phase < strikePhase
      ? smooth(Math.min(1, phase / 0.58))
      : 1 - smooth(Math.min(1, (phase - strikePhase) / 0.09));
  const release = phase >= strikePhase ? Math.sin(Math.min(1, (phase - strikePhase) / 0.2) * Math.PI) : 0;
  poseArm(parts.arms[1], -1.3 - raise, -0.12, 1.42, 0);
  poseArm(parts.arms[0], -1.15 + draw * 0.3 - raise, -1.15 - draw * 0.4, 0.3, -0.4);
  poseBow(parts, draw);
  parts.arrow?.opacity(phase < strikePhase ? 255 : 0);
  // The archer settles back into the draw and sights down the arrow.
  stand(
    parts,
    {
      upper: 0,
      elbow: 0,
      direction: 0,
      crouch: 0.03 * draw,
      lift: 0,
      lean: -0.045 * draw + 0.03 * release - raise * 0.12,
      forward: -0.35 * draw - 0.25 * release,
      nod: 0.05 * draw - 0.05 * release - raise * 0.2,
    },
    0.6,
    0.1,
  );
}
// Aim the contact frame in the isometric view. The shoulders, elbow and wrist keep the authored
// swing; turning the striking arm at its shoulder lets the same blade reach upstage and downstage.
function aimBlow(parts: PersonParts, tool: HeldTool | null, target: Point, weight: number): void {
  if (weight <= 0) return;
  const arm = parts.arms[1], body = parts.body!.matrix;
  const det = body[0] * body[4] - body[1] * body[3] || 1, tx = target.x - body[2], ty = target.y - body[5];
  const x = (body[4] * tx - body[1] * ty) / det, y = (body[0] * ty - body[3] * tx) / det;
  const length = tool === 'spear' ? 17 : tool === 'sword' ? 15 : tool ? 9 : 0;
  const tip = shaft(arm, length), shoulder = arm.shoulder;
  const turn = Math.atan2(y - shoulder.y, x - shoulder.x) - Math.atan2(tip.y - shoulder.y, tip.x - shoulder.x);
  const correction = Math.atan2(Math.sin(turn), Math.cos(turn)) * weight;
  poseArm(arm, arm.turn.upper + correction, arm.turn.elbow, arm.turn.wrist);
  if (twoHanded(tool) && parts.arms[0].free) reachArm(parts.arms[0], shaft(arm, 2.6), 1, 0, 0);
}

/** A point on the painted blade, in the figure's frame before it turns to face left or right. */
function onSword(parts: PersonParts, along: number): Point {
  const arm = parts.arms[1], at = point(arm.wrist.x + along * swordPoint.x, arm.wrist.y + along * swordPoint.y);
  return apply(parts.body!.matrix, apply(arm.forearm!.matrix, apply(arm.hand!.matrix, at)));
}

/** A quadratic through three sampled positions, expressed as a cubic for ThorVG. */
function throughMiddle(shape: ShapeNode, start: Point, middle: Point, end: Point): void {
  const control = point(2 * middle.x - (start.x + end.x) / 2, 2 * middle.y - (start.y + end.y) / 2);
  const a = lerp(start, control, 2 / 3), b = lerp(end, control, 2 / 3);
  shape.cubicTo(a.x, a.y, b.x, b.y, end.x, end.y);
}

/** Sample a sliver of the same aimed cut that moves the hand, even when rendering skips frames. */
function poseBlow(parts: PersonParts, clip: RigClip, tool: HeldTool | null, phase: number, period: number, target?: Point): void {
  const whirling = clip === humanoidClips.whirl;
  const poseAt = (at: number) => {
    poseFromClip(parts, clip, at * clip.frames, tool);
    if (target) {
      const weight = whirling ? 1 - Math.abs(at - 0.625) * 3 : 1 - Math.abs(at - strikePhase) / 0.23;
      aimBlow(parts, tool, target, smooth(Math.max(0, weight)));
    }
  };
  const start = whirling ? 0.32 : strikePhase - 0.22, end = whirling ? 0.86 : strikePhase + 0.12;
  if (tool !== 'sword' || !parts.sword?.alpha || phase <= start || phase >= end) {
    poseAt(phase);
    return;
  }
  const from = Math.max(start, phase - Math.min(0.10, 0.085 / period));
  poseAt(from);
  const tail = onSword(parts, 0.96);
  poseAt((from + phase) / 2);
  const middle = onSword(parts, 0.96), innerMiddle = onSword(parts, 0.86);
  poseAt(phase);
  const tip = onSword(parts, 0.96), innerTip = onSword(parts, 0.76);
  const travel = Math.hypot(tip.x - tail.x, tip.y - tail.y);
  if (travel < 1) return;
  const trail = parts.swordTrail.reset().moveTo(tail.x, tail.y);
  throughMiddle(trail, tail, middle, tip);
  trail.lineTo(innerTip.x, innerTip.y);
  throughMiddle(trail, innerTip, innerMiddle, tail);
  const fade = smooth(Math.min(1, (end - phase) / 0.07));
  trail.close().opacity(Math.round(164 * Math.min(1, travel / 7) * fade));
}
/** Each skill's own pose; the two bow skills are shots, and anything not listed raises a shout. */
const casts: Partial<Record<AbilityId, RigClip>> = {
  challenge: humanoidClips.shout,
  whirl: humanoidClips.whirl,
  burst: humanoidClips.raise,
  frost: humanoidClips.raise,
  mend: humanoidClips.offer,
  sanctuary: humanoidClips.kneel,
  rally: humanoidClips.play,
  dirge: humanoidClips.play,
};
/** Poses a resident `progress` (0..1) of the way through casting `skill`. */
export function animateCast(
  parts: PersonParts,
  skill: AbilityId,
  tool: HeldTool | null,
  progress: number,
  target?: Point,
): void {
  const along = Math.max(0, Math.min(1, progress));
  parts.clearSwordTrail();
  if (tool === 'bow' && (skill === 'aimed' || skill === 'volley')) {
    // A long draw loosed near the end of the cast; a volley is sent high to fall on its mark.
    shootBow(parts, along * (strikePhase + 0.12), skill === 'volley' ? 0.55 : 0);
    return;
  }
  const clip = casts[skill] ?? humanoidClips.shout;
  if (skill === 'whirl') poseBlow(parts, clip, tool, along, 1, target);
  else poseFromClip(parts, clip, along * clip.frames, tool);
}
/** Holding a position: braced over wide feet, weapon forward, breathing. */
/** The arms and head play the phrase while the existing walk continues beneath them. */
export function animateLyre(parts: PersonParts, seconds: number): void {
  const clip = humanoidClips.play, frame = (seconds * 30) % clip.frames;
  const turn = (bone: string) => clipTurn(clip, bone, frame);
  poseArm(parts.arms[1], turn('arm.r.1'), turn('arm.r.2'), turn('hand.r'));
  poseArm(parts.arms[0], turn('arm.l.1'), turn('arm.l.2'), turn('hand.l'));
  parts.nod = turn('head');
}
export function animateBrace(parts: PersonParts, tool: HeldTool | null, seconds: number): void {
  poseFromClip(parts, humanoidClips.brace, seconds * 30, tool);
}
/** Impacts remain on the simulation's strike boundary: every blow clip lands at `strikePhase` of its cycle. */
export function animateAction(
  parts: PersonParts,
  tool: HeldTool | null,
  elapsed: number,
  period: number,
  target?: Point,
): void {
  const phase = (((elapsed % period) + period) % period) / period;
  parts.clearSwordTrail();
  if (tool === 'bow') {
    shootBow(parts, phase, 0);
    return;
  }
  if (tool === 'staff') {
    // A caster lifts the staff upright, then tips its head toward the target on release.
    const raise =
        phase < strikePhase
          ? smooth(Math.min(1, phase / 0.55))
          : 1 - smooth(Math.min(1, (phase - strikePhase) / 0.22)),
      thrust = phase >= strikePhase ? Math.sin(Math.min(1, (phase - strikePhase) / 0.25) * Math.PI) : 0,
      upper = -0.5 - 0.7 * raise,
      elbow = -0.5 * raise;
    poseArm(parts.arms[1], upper, elbow, -0.25 * raise + 0.6 * thrust - upper - elbow);
    if (parts.arms[0].free) poseArm(parts.arms[0], -0.5 - 0.5 * raise, -0.6 - 0.3 * raise, 0.1);
    stand(
      parts,
      {
        upper,
        elbow,
        direction: 0,
        crouch: 0.03 * thrust,
        lift: 0,
        lean: -0.03 * raise + 0.08 * thrust,
        forward: 0.5 * thrust,
        nod: -0.07 * raise + 0.1 * thrust,
      },
      0.45,
      0.3 * thrust,
    );
    return;
  }
  poseBlow(parts, blowOf(tool), tool, phase, period, target);
}

// Work at a tree, a rock face or a frame: the same blow as a fight, without the lunge.
// Contact is supplied by the same clock as the simulation's impact event. Work never leaves
// the ground, squashes the torso by more than a twentieth or shifts it past 0.4 off its spot.
const chop: readonly Key[] = [
  key(0, -1.0, -0.75, -0.75),
  key(0.42, -1.45, -1.5, -1.95, -0.045, -0.26, 0.015, -0.05),
  key(0.56, -1.52, -1.45, -2.08, -0.05, -0.3, 0.02, -0.06),
  key(0.75, -0.86, -0.1, 0.12, 0.065, 0.36, 0.04, 0.1),
  key(0.85, -0.93, -0.2, -0.1, 0.05, 0.26, 0.03, 0.06),
  key(1, -1.0, -0.75, -0.75),
];
// The pick comes down into the stone at the feet.
const dig: readonly Key[] = [
  key(0, -1.0, -0.75, -0.7),
  key(0.42, -1.45, -1.5, -2.0, -0.045, -0.24, 0.015, -0.05),
  key(0.56, -1.52, -1.45, -2.12, -0.05, -0.28, 0.02, -0.06),
  key(0.75, -0.66, -0.1, 0.6, 0.08, 0.36, 0.046, 0.14),
  key(0.85, -0.74, -0.2, 0.36, 0.06, 0.26, 0.038, 0.09),
  key(1, -1.0, -0.75, -0.7),
];
// A hammer is all wrist and forearm: short, brisk, the body barely moving.
const tap: readonly Key[] = [
  key(0, -1.0, -0.8, -0.55),
  key(0.44, -1.25, -1.4, -1.5, -0.02, -0.1, 0.01, -0.03),
  key(0.58, -1.3, -1.36, -1.58, -0.02, -0.1, 0.01, -0.03),
  key(0.75, -0.9, -0.3, 0.3, 0.035, 0.2, 0.025, 0.08),
  key(0.85, -0.95, -0.42, 0.05, 0.03, 0.14, 0.02, 0.05),
  key(1, -1.0, -0.8, -0.55),
];
const workKeys = (tool: HeldTool | null): readonly Key[] =>
  tool === 'pickaxe' ? dig : tool === 'hammer' ? tap : chop;
/** Key time for a work cycle whose contact falls at `impact` of `period`. */
function workPhase(elapsed: number, period: number, impact: number): number {
  const phase = (((elapsed % period) + period) % period) / period,
    contact = impact / period;
  return phase <= contact ? (phase / contact) * 0.75 : 0.75 + ((phase - contact) / (1 - contact)) * 0.25;
}
export function workPose(
  elapsed: number,
  period: number,
  impact: number,
  tool: HeldTool | null = 'axe',
): ActionPose {
  return blend(workKeys(tool), workPhase(elapsed, period, impact), 3);
}
export function animateWork(
  parts: PersonParts,
  tool: HeldTool | null,
  elapsed: number,
  period: number,
  impact: number,
): void {
  const pose = workPose(elapsed, period, impact, tool);
  if (!tool) {
    // Empty hands draw back, then take hold and pull: they never mime an invisible tool.
    const at = workPhase(elapsed, period, impact),
      reach = at <= 0.75 ? smooth(Math.max(0, (at - 0.4) / 0.35)) : 1 - smooth((at - 0.75) / 0.25),
      shoulder = parts.arms[1].shoulder.y;
    reachArm(parts.arms[1], { x: 3.4 + reach * 3.4, y: shoulder + 2.6 + reach * 2.6 }, 1, 0, 0);
    if (parts.arms[0].free)
      reachArm(parts.arms[0], { x: 1.8 + reach * 3, y: shoulder + 3.2 + reach * 2.4 }, 1, 0, 0);
    stand(
      parts,
      {
        ...pose,
        lean: 0.01 + reach * 0.07,
        forward: reach * 0.38,
        crouch: 0.01 + reach * 0.04,
        nod: reach * 0.12,
        lift: 0,
      },
      0.35,
    );
  } else {
    swing(parts, tool, pose, tool === 'hammer' ? point(3.6, parts.arms[1].shoulder.y + 5.4) : null, 1.55);
    stand(parts, pose, 0.45);
  }
  parts.shadow?.transform([1, 0, 0, 0, 1, 0, 0, 0, 1]);
}
/** Stooping to take up what was felled or broken loose: `amount` rises to 1 and falls away. */
export function animateGather(parts: PersonParts, amount: number): void {
  const shoulder = parts.arms[1].shoulder.y;
  reachArm(parts.arms[1], { x: 4.6, y: shoulder + 8.4 }, amount, 0, 0);
  if (parts.arms[0].free) reachArm(parts.arms[0], { x: 2.6, y: shoulder + 8.6 }, amount, 0, 0);
  stand(
    parts,
    {
      upper: 0,
      elbow: 0,
      direction: 0,
      crouch: 0.15 * amount,
      lift: 0,
      lean: 0.14 * amount,
      forward: 0.5 * amount,
      nod: 0.22 * amount,
    },
    0.3 * amount,
  );
}

/** Down beside someone who has fallen: bent low over them, both hands pressing in a steady rhythm. */
export function animateTend(parts: PersonParts, seconds: number): void {
  // Two presses a second: down sharply, up slowly. One knee is on the ground beside the fallen.
  const beat = (seconds * 2) % 1,
    press = beat < 0.25 ? smooth(beat / 0.25) : 1 - smooth((beat - 0.25) / 0.75);
  parts.nod = 0.22 + press * 0.06;
  plant(parts, { kneel: 1, lean: 0.4 + press * 0.06, forward: 0.4, sink: 0, lift: 0, feet: [0, 0] });
  reachArm(parts.arms[1], intoBody(parts, point(6.4, -2.4 + press * 1.1)), 1, 0, 0);
  if (parts.arms[0].free) reachArm(parts.arms[0], intoBody(parts, point(4.8, -2.2 + press * 1.1)), 1, 0, 0);
}

/** Raise, hold and lower, with a quiet wrist at either end of the arc. */
function liftBetween(t: number, start: number, raised: number, leave: number, end: number): number {
  const ease = (v: number) => smooth(Math.max(0, Math.min(1, v)));
  return ease((t - start) / (raised - start)) * (1 - ease((t - leave) / (end - leave)));
}
/** Time since the portion was served. A meal has two bites; a drink tips only after the rim reaches the lips. */
export function animateSip(parts: PersonParts, seconds: number, drinking: boolean): void {
  ensureWorkProps(parts);
  const up = drinking
      ? liftBetween(seconds, 0.06, 0.66, 1.38, 1.93)
      : liftBetween(seconds, 0.04, 0.66, 0.9, 1.45) + liftBetween(seconds, 1.48, 2.04, 2.3, 2.92),
    tilt = drinking ? liftBetween(seconds, 0.55, 0.98, 1.2, 1.53) : 0,
    chew = drinking ? 0 : liftBetween(seconds, 0.8, 1, 2.6, 2.94) * (0.5 + 0.5 * Math.cos(seconds * 13)),
    arm = parts.arms[1];
  reachArm(arm, point(drinking ? 3.1 : 2.45, parts.neck.y - (drinking ? 0.65 : 1.45)), up, -0.1, -0.15);
  if (parts.arms[0].free) poseArm(parts.arms[0], -0.18 * up, -(drinking ? 0.25 : 0.65) * up);
  const grip = handOf(arm),
    turn = drinking ? -0.75 * tilt : -0.22 * up,
    size = drinking || seconds < 0.9 ? 1 : 0.82,
    c = Math.cos(turn) * size,
    s = Math.sin(turn) * size;
  const prop = drinking ? parts.cup : parts.bread;
  prop?.transform([c, -s, grip.x, s, c, grip.y, 0, 0, 1]).opacity(255);
  stand(
    parts,
    {
      upper: 0,
      elbow: 0,
      direction: 0,
      crouch: 0,
      lift: 0,
      lean: drinking ? -0.03 * tilt : 0.035 * up,
      forward: 0,
      nod: drinking ? -0.16 * tilt : 0.1 * up + 0.045 * chew,
    },
    0,
  );
}
/** Brooding: shoulders dropped and the head hung, hardly moving. */
export function animateBrood(parts: PersonParts, seconds: number): void {
  const sigh = Math.sin(seconds * 0.9) * 0.01;
  stand(
    parts,
    { upper: 0, elbow: 0, direction: 0, crouch: 0.04 + sigh, lift: 0, lean: 0.05, forward: 0, nod: 0.26 },
    0,
  );
}
