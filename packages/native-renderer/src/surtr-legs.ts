import { mixTone, palette } from '../../content/src/midgard-palette';
import { clamp } from '../../engine/src/numeric';
import { humanoidClips } from './humanoid-rig';
import type { RigClip } from './rig-clip';
import type { BoneSpec, RigPose, Skeleton } from './rig-skeleton';
import { SkinnedPath, type OutlinePoint } from './rig-skinned-path';
import type { RigSkin } from './rig-skin';

const walk = humanoidClips.walk, halfCycle = walk.frames / 2;
const reach = 1.8, clearance = 0.62;

/** Each foot travels back at ground height, then swings forward while the other supports the body. */
function steps(offset: number) {
  const shiftX = new Float32Array(walk.frames + 1), shiftY = new Float32Array(walk.frames + 1);
  for (let frame = 0; frame <= walk.frames; frame++) {
    const phase = ((frame + offset) % walk.frames) / halfCycle;
    if (phase < 1) {
      shiftX[frame] = (1 - 2 * phase) * reach;
    } else {
      const t = phase - 1, forward = t * t * (3 - 2 * t);
      shiftX[frame] = (2 * forward - 1) * reach;
      shiftY[frame] = -clearance * Math.sin(Math.PI * t) ** 2;
    }
  }
  return { shiftX, shiftY };
}

/** A two-beat giant walk with the body's weight moving over planted soles. */
export const giantBossWalk: RigClip = {
  ...walk,
  name: 'planted giant walk',
  planted: true,
  tracks: new Map([
    ...walk.tracks,
    ['hips', { shiftY: Float32Array.from({ length: walk.frames + 1 }, (_, frame) =>
      0.07 + 0.3 * Math.cos(Math.PI * frame / halfCycle) ** 2) }],
    ['step.l', steps(0)],
    ['step.r', steps(halfCycle)],
  ]),
};

const farTone = mixTone(palette.ash.shade, palette.ash.lit, 0.48);
const sides = ['l', 'r'] as const;

/** The knee outline shares the shin's pivot, with a smaller turn to keep the shape from buckling. */
export function bossKneeJoints(stance: number, height: number): BoneSpec[] {
  return sides.map(side => ({ name: `knee-outline.${side}`, parent: `leg.${side}.1`,
    x: side === 'l' ? -stance : stance, y: -height }));
}

export function poseBossKnees(skeleton: Skeleton, pose: RigPose): void {
  for (const side of sides) {
    const shin = skeleton.bone(`leg.${side}.2`), outline = skeleton.bone(`knee-outline.${side}`);
    pose.angle[outline] = 0.3 * clamp(pose.angle[shin], skeleton.min[shin], skeleton.max[shin]);
  }
}

/** One continuous outline per leg. The hip and knee carry the sides, and the heel and toe share the foot bone. */
export function dressSurtrLegs(skin: RigSkin): void {
  const { skeleton } = skin;
  for (const side of sides) {
    const thigh = `leg.${side}.1`, shin = `leg.${side}.2`, foot = `foot.${side}`, kneeOutline = `knee-outline.${side}`,
      x = skeleton.restX[skeleton.bone(thigh)], hip = skeleton.restY[skeleton.bone(thigh)],
      knee = skeleton.restY[skeleton.bone(shin)], ankle = skeleton.restY[skeleton.bone(foot)];
    const outline: OutlinePoint[] = [
      [x - 3.6, hip - 2.8, thigh],
      [x + 3.5, hip - 2.8, thigh],
      [x + 3.15, knee, kneeOutline],
      // The lower calf carries both sides down toward the sole. A long curve bridges the ankle.
      [x + 3.1, ankle - 4.15, shin],
      [x + 3.55, 0, foot, true],
      [x - 3.1, 0, foot, true],
      [x - 3.06, ankle - 4.15, shin],
      [x - 3.15, knee, kneeOutline],
    ];
    skin.outline(side === 'l' ? farTone : palette.ash.lit, new SkinnedPath(skeleton, [outline]));
  }
}
