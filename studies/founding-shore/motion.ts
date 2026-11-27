// The same poses drive the cinematic shot and the scaled resident proofs.
export const residents = ['yrsa', 'ivar', 'una'] as const;
export type Resident = (typeof residents)[number];
export const framesPerSecond = 24;
export const loopFrames = 168;
export const poseCount = 32;
export const atlasColumns = 16;
export const rowsPerResident = poseCount / atlasColumns;

type Key = readonly [phase: number, angle: number, x?: number, y?: number];
type Track = readonly Key[];
type Gesture = { start: number; end: number; joints: Record<string, Track> };
export type Turn = { angle: number; x: number; y: number };

const gestures: Record<Resident, Gesture> = {
  yrsa: {
    start: 0, end: 55,
    joints: {
      body: [[0, 0], [.18, -3, -1, 1], [.49, 4, 1, -1], [.70, 2], [1, 0]],
      head: [[0, 0], [.19, -7], [.48, 6], [.72, 3], [1, 0]],
      work: [[0, 0], [.18, -10, 0, 1], [.48, 26, 1, -1], [.62, 29], [.78, 19], [1, 0]],
      follow: [[0, 0], [.24, 5], [.54, -12], [.76, 5], [1, 0]],
    },
  },
  ivar: {
    start: 49, end: 113,
    joints: {
      body: [[0, 0], [.2, -3, -1, 1], [.54, 6, 3, 2], [.76, 4, 2, 1], [1, 0]],
      head: [[0, 0], [.24, 4], [.55, -7], [.77, -4], [1, 0]],
      work: [[0, 0], [.18, 6, 0, 1], [.49, -19, 1, -4], [.70, -17, 1, -3], [1, 0]],
      follow: [[0, 0], [.25, 3], [.62, -8], [.80, 3], [1, 0]],
    },
  },
  una: {
    start: 105, end: loopFrames - 1,
    joints: {
      body: [[0, 0], [.24, -3, -.5, -.8], [.48, 3, .6, .6], [.73, -2], [1, 0]],
      head: [[0, 0], [.24, -8], [.48, 2], [.70, -6], [1, 0]],
      work: [[0, 0], [.19, -11], [.29, 9, 2, 0], [.46, -9], [.57, 8, 2, 0], [.74, -7], [.83, 6, 1, 0], [1, 0]],
      follow: [[0, 0], [.30, 8], [.52, -6], [.77, 4], [1, 0]],
      cape: [[0, 0], [.3, 3], [.57, -4], [.80, 2], [1, 0]],
    },
  },
};

export function poseIndex(who: Resident, frame: number): number {
  const { start, end } = gestures[who];
  if (frame <= start || frame >= end) return 0;
  const phase = (frame - start) / (end - start);
  return Math.round(phase * (poseCount - 1));
}

function sample(keys: Track, t: number): Turn {
  let i = 1;
  while (i < keys.length - 1 && t > keys[i][0]) i++;
  const [lo, r0, x0 = 0, y0 = 0] = keys[i - 1];
  const [hi, r1, x1 = 0, y1 = 0] = keys[i];
  const k = (t - lo) / (hi - lo);
  const s = k * k * (3 - 2 * k);
  return { angle: r0 + (r1 - r0) * s, x: x0 + (x1 - x0) * s, y: y0 + (y1 - y0) * s };
}

export function pose(who: Resident, index: number): Record<string, Turn> {
  return Object.fromEntries(Object.entries(gestures[who].joints)
    .map(([joint, keys]) => [joint, sample(keys, index / (poseCount - 1))]));
}
