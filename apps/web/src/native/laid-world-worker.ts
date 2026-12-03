// Generate a clean shore off the main thread for starting or resuming a game.
import { setExperiments, type Experiments } from '../../../../packages/engine/src/experiments';
import { shoreSamples, type ShoreRecipe } from '../../../../packages/engine/src/laid-worlds';
import { freshShore } from '../../../../packages/engine/src/saved-shore';
import { packWorld } from '../../../../packages/engine/src/save-game';

self.onmessage = ({ data }: MessageEvent<{ recipe: ShoreRecipe; experiments: Experiments }>) => {
  try {
    setExperiments(data.experiments);
    const map = freshShore(data.recipe),
      bytes = packWorld(map).slice(), shore = shoreSamples(map)?.slice();
    self.postMessage({ bytes, shore }, { transfer: shore ? [bytes.buffer, shore.buffer] : [bytes.buffer] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
