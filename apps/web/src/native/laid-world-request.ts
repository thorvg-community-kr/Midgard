import './experiment-settings';
import { currentExperiments } from '../../../../packages/engine/src/experiments';
import {
  expectLaidWorld, foundingShore, laidWorldComing, offerLaidWorld, ShoreLayout, validShoreRecipe, type ShoreRecipe,
} from '../../../../packages/engine/src/laid-worlds';
import { unpackWorld } from '../../../../packages/engine/src/save-game';
import { WorldMap } from '../../../../packages/engine/src/world-map';
import { useGroundContourSnapshot, type GroundContourSnapshot } from '../../../../packages/native-renderer/src/ground-contours';

/** Prepare the founding shore for a new game, or the exact seed, dimensions and layout from a saved game. */
export function layWorldInBackground(source: number | ShoreRecipe): Promise<void> {
  const { seed, width, height, layout } = typeof source === 'number' ? foundingShore(source) : source;
  const recipe = { seed, width, height, layout };
  if (!validShoreRecipe(recipe)) return Promise.resolve();
  const already = laidWorldComing(recipe);
  if (already) return already;
  const experiments = currentExperiments();
  const done = new Promise<void>((resolve) => {
    const prepare = () => void WorldMap.prepare(recipe.seed, recipe.width, recipe.height, recipe.layout !== ShoreLayout.Raw)
      .then(resolve, () => resolve());
    let worker: Worker;
    try {
      worker = new Worker(new URL('./laid-world-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      prepare();
      return;
    }
    const fallBack = () => {
      worker.terminate();
      prepare();
    };
    worker.onmessage = ({ data }: MessageEvent<{ bytes?: Uint8Array; shore?: Float64Array; contours?: GroundContourSnapshot; error?: string }>) => {
      const bytes = data.bytes;
      if (!bytes) {
        console.warn('Could not lay the world on a worker:', data.error);
        fallBack();
        return;
      }
      if (data.contours) useGroundContourSnapshot(data.contours);
      offerLaidWorld(recipe, () => unpackWorld(bytes), data.shore);
      worker.terminate();
      resolve();
    };
    worker.onerror = fallBack;
    worker.postMessage({ recipe, experiments, prepareContours: typeof source === 'number' });
  });
  expectLaidWorld(recipe, done);
  return done;
}
