// Whole painted exposures and their registered in-betweens, baked from pawnfolk plates 02–05.
import drawings from './assets/sprout-cels.json';
import { rig, type Exposure } from './sprout-skeleton';

export type CelZone =
  | 'body'
  | 'sleeve'
  | 'head'
  | 'tool'
  | 'shield'
  | 'pack'
  | 'fingers'
  | 'front'
  | 'robe'
  | 'wrap'
  | 'apron'
  | 'sash'
  | 'mail'
  | 'step'
  | 'jacket'
  | 'armed'
  | 'stride';
type Paint = readonly [string, number];
export interface Cel {
  /** Neck, eye, waist, rear and front soles, both grips and the tip, relative to the grounded stance. */
  p: readonly number[];
  z: Partial<Record<CelZone, readonly [readonly Paint[], readonly Paint[]]>>;
}
interface Track {
  times: readonly number[];
  frames: readonly number[];
}
const data = drawings as unknown as {
  frames: readonly Cel[];
  tracks: Record<string, Track>;
  paths: readonly string[];
};
const paths = new Map<number, Int16Array>();
export const celAt = (id: number): Cel => data.frames[id];

/** Packed contours in half sheet pixels: vertex count, then absolute x/y pairs, for each ring. */
export function celPath(id: number): Int16Array {
  let points = paths.get(id);
  if (!points) {
    const bytes = atob(data.paths[id]);
    let cursor = 0;
    const read = (): number => {
      let value = 0,
        shift = 0,
        byte: number;
      do {
        byte = bytes.charCodeAt(cursor++);
        value |= (byte & 127) << shift;
        shift += 7;
      } while (byte & 128);
      return value;
    };
    const signed = (n: number) => (n >>> 1) ^ -(n & 1);
    const result: number[] = [];
    while (cursor < bytes.length) {
      const count = read();
      result.push(count);
      let x = 0,
        y = 0;
      for (let k = 0; k < count; k++) {
        x += signed(read());
        y += signed(read());
        result.push(x, y);
      }
    }
    points = Int16Array.from(result);
    paths.set(id, points);
  }
  return points;
}

export function celFrame(track: string, phase: number): number {
  const { times, frames } = data.tracks[track];
  let lo = 0,
    hi = times.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid] <= phase + 0.00001) lo = mid;
    else hi = mid;
  }
  return frames[lo];
}

export function exposurePhase(p: Exposure): number {
  const keys = rig.clips[p.clip];
  if (!keys?.length) return p.phase;
  let i = keys.length - 1;
  while (i && rig.keys[keys[i]].phase > p.phase) --i;
  const a = rig.keys[keys[i]],
    b = rig.keys[keys[i + 1] ?? keys[0]];
  const end = i + 1 < keys.length ? b.phase : 1;
  if (end <= a.phase || (!p.loop && i === keys.length - 1)) return a.phase;
  const t = (p.phase - a.phase) / (end - a.phase);
  const gait = p.clip === 'walk' || p.clip === 'run' || p.clip === 'carry';
  const eased = gait ? t : b.cue && i + 1 < keys.length ? t * t : a.cue ? t * (2 - t) : t * t * (3 - 2 * t);
  return a.phase + (end - a.phase) * eased;
}
