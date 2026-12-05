// Generate a clean shore off the main thread for starting or resuming a game.
import { setExperiments, type Experiments } from '../../../../packages/engine/src/experiments';
import { shoreSamples, type ShoreRecipe } from '../../../../packages/engine/src/laid-worlds';
import { freshShore } from '../../../../packages/engine/src/saved-shore';
import { packWorld } from '../../../../packages/engine/src/save-game';
import { groundContourSnapshot, contourJobs, type GroundContourSnapshot } from '../../../../packages/native-renderer/src/ground-contours';
import { paintGround } from '../../../../packages/native-renderer/src/terrain-painter';
import { paintBeyond } from '../../../../packages/native-renderer/src/land-beyond';
import { SceneNode } from '../../../../packages/native-renderer/src/paint';

self.onmessage = ({ data }: MessageEvent<{ recipe: ShoreRecipe; experiments: Experiments; prepareContours: boolean }>) => {
  try {
    setExperiments(data.experiments);
    const map = freshShore(data.recipe),
      bytes = packWorld(map).slice(), shore = shoreSamples(map)?.slice();
    const transfer = shore ? [bytes.buffer, shore.buffer] : [bytes.buffer];
    let contours: GroundContourSnapshot | undefined;
    if (data.prepareContours) {
      try {
        for (const build of contourJobs(() => {
          paintGround(new SceneNode(), map, undefined, true);
          paintBeyond(new SceneNode(), map, map.camp());
        })) build();
        contours = groundContourSnapshot();
      } catch (error) {
        console.warn('Terrain outlines will be drawn when the game starts:', error);
      }
      if (contours) {
        for (const layer of contours.layers) transfer.push(layer.buffer);
        for (const path of contours.paths.values()) transfer.push(path.buffer);
      }
    }
    self.postMessage({ bytes, shore, contours }, { transfer });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
