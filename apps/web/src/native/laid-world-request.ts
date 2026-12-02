import './experiment-settings';
import { currentExperiments } from '../../../../packages/engine/src/experiments';
import { expectLaidWorld, laidWorldComing, offerLaidWorld } from '../../../../packages/engine/src/laid-worlds';
import { WorldMap } from '../../../../packages/engine/src/world-map';

/**
 * Starts making the new game's map for `seed` on a worker; the main thread only reads it when the game begins. Where
 * no worker can run, the map is generated a few milliseconds a frame instead (`WorldMap.prepare`).
 */
export function layWorldInBackground(seed: number): Promise<void> {
  const already = laidWorldComing(seed);
  if (already) return already;
  const experiments = currentExperiments(),
    arena = !!experiments.arena;
  const done = new Promise<void>((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./laid-world-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      void WorldMap.prepare(seed, 176, 176, true).finally(resolve);
      return;
    }
    const fallBack = () => {
      worker.terminate();
      void WorldMap.prepare(seed, 176, 176, true).finally(resolve);
    };
    worker.onmessage = ({ data }: MessageEvent<{ bytes?: Uint8Array; shore?: Float64Array; error?: string }>) => {
      if (!data.bytes) {
        console.warn('Could not lay the world on a worker:', data.error);
        fallBack();
        return;
      }
      offerLaidWorld(seed, arena, data.bytes, data.shore);
      worker.terminate();
      resolve();
    };
    worker.onerror = fallBack;
    worker.postMessage({ seed, experiments });
  });
  expectLaidWorld(seed, arena, done);
  return done;
}
