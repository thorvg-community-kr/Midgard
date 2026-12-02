// A new game's map is the same for a seed every time: generated, its shore laid (`shapeShore`) and its field cleared.
// It is made once on another thread and kept here packed, so starting a game only reads it.
import { browOf, browReach } from './brow-shape';
import { experiment } from './experiments';
import { unpackWorld } from './save-game';
import type { WorldMap } from './world-map';

const key = (seed: number): string => `${seed >>> 0}/${experiment('arena') ? 'brow' : 'strand'}`;
const packed = new Map<string, { bytes: Uint8Array; shore?: Float64Array }>();
const shores = new WeakMap<WorldMap, Float64Array>();
const coming = new Map<string, Promise<void>>();
const read = new Map<string, WorldMap>();

/** A map made elsewhere for `seed` under the switches of `arena`, packed by `packWorld`. */
export function offerLaidWorld(seed: number, arena: boolean, bytes: Uint8Array, shore?: Float64Array): void {
  packed.set(`${seed >>> 0}/${arena ? 'brow' : 'strand'}`, { bytes, shore });
}
/**
 * Every half-tile sample of the shore's reach on a laid map (`browReach`), the noise the ground, the land beyond and
 * the play area all read: made where the map is made, so the thread that draws it reads it instead.
 */
export function shoreSamples(map: WorldMap): Float64Array | undefined {
  const brow = browOf(map), grid = brow?.samples;
  if (!brow || !grid) return undefined;
  for (let j = 0; j < grid.height; ++j) for (let i = 0; i < grid.width; ++i) browReach(brow, i / 2, j / 2);
  return grid.values;
}
/** Gives a laid map's shore its samples again once its shore is laid (`shapeShore` makes them anew). */
export function restoreShoreSamples(map: WorldMap): void {
  const shore = shores.get(map), grid = browOf(map)?.samples;
  if (shore && grid && grid.values.length === shore.length) grid.values.set(shore);
  shores.delete(map);
}
export function expectLaidWorld(seed: number, arena: boolean, done: Promise<void>): void {
  const k = `${seed >>> 0}/${arena ? 'brow' : 'strand'}`;
  coming.set(k, done);
  void done.finally(() => coming.delete(k));
}
/** Resolves once a map for `seed` is here, or undefined when none is being made. */
export function laidWorldComing(seed: number): Promise<void> | undefined {
  return packed.has(key(seed)) ? Promise.resolve() : coming.get(key(seed));
}
/** Reads the laid map for `seed` ahead, on a frame of its own, for the next `takeLaidWorld`; true when it is here. */
export function readLaidWorld(seed: number): boolean {
  const k = key(seed), laid = packed.get(k);
  if (!laid) return false;
  if (!read.has(k)) {
    const map = unpackWorld(laid.bytes);
    if (laid.shore) shores.set(map, laid.shore);
    read.set(k, map);
  }
  return true;
}
/** A fresh copy of the laid map for `seed`, or undefined when none was made. */
export function takeLaidWorld(seed: number): WorldMap | undefined {
  const ahead = read.get(key(seed));
  if (ahead) {
    read.delete(key(seed));
    return ahead;
  }
  const laid = packed.get(key(seed));
  if (!laid) return undefined;
  const map = unpackWorld(laid.bytes);
  if (laid.shore) shores.set(map, laid.shore);
  return map;
}
