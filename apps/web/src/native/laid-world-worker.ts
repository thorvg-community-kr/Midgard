// Makes a new game's map off the main thread: generated, its shore laid and its field cleared (`laid-worlds.ts`).
import { setExperiments, type Experiments } from '../../../../packages/engine/src/experiments';
import { clearField } from '../../../../packages/engine/src/play-area-settling';
import { shoreSamples } from '../../../../packages/engine/src/laid-worlds';
import { packWorld } from '../../../../packages/engine/src/save-game';
import { shapeShore } from '../../../../packages/engine/src/shore-shaping';
import { Town } from '../../../../packages/engine/src/town';
import { WorldMap } from '../../../../packages/engine/src/world-map';

self.onmessage = ({ data }: MessageEvent<{ seed: number; experiments: Experiments }>) => {
  try {
    setExperiments(data.experiments);
    const town = new Town(WorldMap.generate(data.seed, 176, 176, true), 176, false, true);
    shapeShore(town);
    clearField(town);
    const bytes = packWorld(town.world).slice(),
      shore = shoreSamples(town.world)?.slice();
    self.postMessage({ bytes, shore }, { transfer: shore ? [bytes.buffer, shore.buffer] : [bytes.buffer] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
