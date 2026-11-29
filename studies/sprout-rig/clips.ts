import { harvestTiming } from '../../packages/engine/src/work-timing';
import { cueTo, sampleClip, sampleTravel, sproutFrameRate, sproutTravelFrames, type SproutPose } from '../../packages/native-renderer/src/sprout-skeleton';

export const reviewFps = sproutFrameRate;
export const reviewClips = [
  { id: 'idle', label: 'Idle', frames: 62, item: null },
  { id: 'walk', label: 'Walk', frames: sproutTravelFrames.walk, item: null },
  { id: 'run', label: 'Run', frames: sproutTravelFrames.run, item: null },
  { id: 'hop', label: 'Jump', frames: 18, item: null },
  { id: 'axe', label: 'Chop', frames: 26, item: 'axe' },
] as const;
export type ReviewClip = typeof reviewClips[number];
export const lottieStage = { width: 244, height: 285, x: 113, y: 246 };

export function reviewPose(out: SproutPose, clip: ReviewClip, time: number): SproutPose {
  if (clip.id === 'walk' || clip.id === 'run') return sampleTravel(out, clip.id, time);
  if (clip.id === 'axe')
    time = cueTo('axe', time, harvestTiming.impact * reviewFps / clip.frames);
  return sampleClip(out, clip.id, time, clip.id !== 'hop');
}
