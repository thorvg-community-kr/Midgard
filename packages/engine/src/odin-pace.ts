/** A god does not feel slow on a wide map: Odin walks this many times a resident's pace. */
export const odinPace = 1.7;
/**
 * Odin walks at a steady pace (the user, 2026-11-29: "Odin's speed jumps about too much when he moves; make him walk
 * steadily"): the ground changes his speed only a little, and any change of speed comes on gradually.
 */
export const odinGaitRules = {
  /** Share of the ground's own difference from open ground that Odin feels (roads, forest, rock, snow). */
  ground: 0.25,
  /** Seconds over which his speed eases two thirds of the way to a new pace. */
  ease: 0.35,
};
/** His pace of late, eased; kept between ticks and never saved (a load starts at the pace of where he stands). */
export class OdinGait {
  speed = -1;
  at = -1;
}
/** Odin's speed this tick: `open` is his speed on open ground, `target` what the ground and his state would give. */
export function steadyOdinSpeed(gait: OdinGait, time: number, open: number, target: number): number {
  const wanted = open + (target - open) * odinGaitRules.ground;
  if (gait.speed < 0 || time < gait.at || time - gait.at > 1) gait.speed = wanted;
  else if (time > gait.at) gait.speed += (wanted - gait.speed) * Math.min(1, (time - gait.at) / odinGaitRules.ease);
  gait.at = time;
  return gait.speed;
}

