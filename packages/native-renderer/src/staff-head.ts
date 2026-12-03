// Where a mage's spell leaves its staff (the user, 2026-12-03: "The magic seems to come out of the face, not the
// staff"): the head of the staff as the figure holds it at the contact of the clip that throws it, solved on the same rig
// the figure is posed with (`sprout-modular-motion.ts`), turned to the side the caster faces and grown with its tier.
import { project, type Point } from '../../engine/src/geometry';
import type { Person } from '../../engine/src/person';
import { sproutTier } from '../../engine/src/sprout-rules';
import { sproutHeight } from './sprout-appearance';
import { ModularSproutMotion, skillCues, sproutSockets } from './sprout-modular-motion';
import { cuePhase, newPose } from './sprout-skeleton';
import { tierLook } from './world-sprouts';

/** How far along its tool bone a staff's head is, in paper units (the crowns of `sprout-kind-wear.ts` lie at 65 to 90). */
export const staffHeadAlong = 76;
/** Paper units to pixels at zoom 1 (`sprout-modular-figure.ts`). */
const unit = sproutHeight / 177;
const motion = new ModularSproutMotion();
const known = new Map<string, { x: number; y: number }>();

/** The staff's head at the contact of `clip`, in pixels at zoom 1 from the foot of a tree child of the first tier facing right. */
function headAt(clip: string): { x: number; y: number } {
  let at = known.get(clip);
  if (!at) {
    const pose = newPose();
    pose.clip = clip;
    pose.phase = skillCues[clip] ?? Math.max(0, cuePhase(clip));
    pose.loop = false;
    motion.sample(pose, 'staff', false);
    const p = motion.frame.carry(sproutSockets.tool, staffHeadAlong, 0);
    known.set(clip, (at = { x: p.x * unit, y: p.y * unit }));
  }
  return at;
}

/**
 * Where a spell thrown by `caster` from `from` toward `to` leaves its staff, as a shift in pixels from the caster's foot
 * (`y` up the screen is negative): `clip` is the clip that throws it, `cast` for a plain bolt, `hurl` for a thrown skill.
 */
export function staffLaunch(caster: Person | null | undefined, from: Point, to: Point, clip = 'cast'): { x: number; y: number } {
  const head = headAt(clip), size = tierLook.scale[caster ? sproutTier(caster) : 1] ?? 1,
    a = project(from.x, from.y), b = project(to.x, to.y), side = b.x < a.x ? -1 : 1;
  return { x: head.x * size * side, y: head.y * size };
}
