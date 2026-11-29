// Contact timing and normalized exposures for the tree child rig and the cel comparison.
import source from './assets/sprout-metadata.json';
import { recoilSeconds } from './hit-response';
export const rig = source as unknown as {
  height: number;
  ground: number;
  clips: Record<string, readonly string[]>;
  keys: Record<string, { phase: number; cue: boolean; lift: number }>;
};
export const momentSeconds = { struck: Math.max(0.36, recoilSeconds), take: 0.9 };
export const hopSeconds = 0.75;
export const sproutFrameRate = 24;
export const sproutTravelFrames = { walk: 23, run: 16, carry: 23 } as const;
export type SproutTravelClip = keyof typeof sproutTravelFrames;
export const isSproutTravel = (clip: string): clip is SproutTravelClip =>
  clip === 'walk' || clip === 'run' || clip === 'carry';

export interface Exposure {
  clip: string;
  phase: number;
  loop: boolean;
  opposite: boolean;
}
export interface SproutPose extends Exposure {
  // The solver blends the departing exposure into the current pose.
  previous: Exposure | null;
  blend: number;
}
export const newPose = (): SproutPose => ({
  clip: 'idle',
  phase: 0,
  loop: true,
  opposite: false,
  previous: null,
  blend: 1,
});

const clipForKey = new Map(
  Object.entries(rig.clips).flatMap(([clip, keys]) => keys.map((key) => [key, clip] as const)),
);

export function sampleClip(
  out: SproutPose,
  clip: string,
  phase: number,
  loop = true,
  opposite = false,
): SproutPose {
  out.clip = clip;
  out.phase = Math.max(0, Math.min(1, phase));
  out.loop = loop;
  out.opposite = opposite;
  out.previous = null;
  out.blend = 1;
  return out;
}

/** Each reviewed travel cycle has two alternating steps. */
export function sampleTravel(out: SproutPose, clip: SproutTravelClip, cycle: number): SproutPose {
  const step = cycle * 2;
  const opposite = step >= 1;
  return sampleClip(out, clip, step - Number(opposite), true, opposite);
}
export function keyPose(out: SproutPose, name: string): SproutPose {
  return sampleClip(out, clipForKey.get(name)!, rig.keys[name].phase, false);
}
export function copyPose(out: SproutPose, from: SproutPose): SproutPose {
  Object.assign(out, from);
  return out;
}
export function mixPose(out: SproutPose, a: SproutPose, b: SproutPose, t: number): SproutPose {
  if (t <= 0) return copyPose(out, a);
  if (t >= 1) return copyPose(out, b);
  const previous = { clip: a.clip, phase: a.phase, loop: a.loop, opposite: a.opposite };
  copyPose(out, b);
  out.previous = previous;
  out.blend = t;
  return out;
}
export function cuePhase(clip: string): number {
  const timing = clip === 'cast' ? 'thrust' : clip === 'dig' ? 'hammer' : clip;
  for (const key of rig.clips[timing] ?? []) if (rig.keys[key].cue) return rig.keys[key].phase;
  return -1;
}
export function cueTo(clip: string, phase: number, contact: number): number {
  const cue = cuePhase(clip);
  if (cue < 0 || contact <= 0 || contact >= 1) return phase;
  return phase < contact ? (phase * cue) / contact : cue + ((phase - contact) * (1 - cue)) / (1 - contact);
}

/** A kneeling child lowers its weight almost steadily while returning a raised tool.
 * Other changes have room for a full ease into and out of the departing pose. */
export function changeBlend(clip: string, t: number): number {
  const smooth = t * t * (3 - 2 * t);
  return clip === 'kneel' ? (t + smooth) / 2 : smooth;
}

/** A reaction begins on its event frame. Allow enough passing poses for a raised
 * implement or a shield on the back to travel with the hands into the new pose. */
export const changeSteps = 24;
export function momentBlend(clip: 'take' | 'brace' | 'struck', t: number): number {
  const enter = clip === 'struck' ? .50 : clip === 'brace' ? .46 : .24;
  const leave = clip === 'struck' || clip === 'brace' ? .46 : .36;
  return Math.max(0, Math.min(1, t / enter, (1 - t) / leave));
}
