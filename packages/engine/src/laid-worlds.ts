// A new game's map is the same for a seed every time: generated, its shore laid (`shapeShore`) and its field cleared.
// It is made once on another thread and kept here packed, so starting a game only reads it.
import { experiment } from './experiments';
import { unpackWorld } from './save-game';
import type { WorldMap } from './world-map';

const key = (seed: number): string => `${seed >>> 0}/${experiment('arena') ? 'brow' : 'strand'}`;
const packed = new Map<string, Uint8Array>();
const coming = new Map<string, Promise<void>>();

/** A map made elsewhere for `seed` under the switches of `arena`, packed by `packWorld`. */
export function offerLaidWorld(seed: number, arena: boolean, bytes: Uint8Array): void {
  packed.set(`${seed >>> 0}/${arena ? 'brow' : 'strand'}`, bytes);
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
/** A fresh copy of the laid map for `seed`, or undefined when none was made. */
export function takeLaidWorld(seed: number): WorldMap | undefined {
  const bytes = packed.get(key(seed));
  return bytes ? unpackWorld(bytes) : undefined;
}
