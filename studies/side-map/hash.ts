// A fingerprint of Map 1 as laid (tiles, fields and the World Tree's plan), to show a change left it as it was.
// node studies/side-map/run.mjs hash <seeds...>
import { createHash } from 'node:crypto';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { branchPlan } from '../../packages/native-renderer/src/world-tree';

setExperiments({ ...experimentDefaults(), sideMap: false });
for (const seed of process.argv.slice(2).map(Number)) {
  const map = newOdinTown(seed).world, h = createHash('sha256');
  for (const t of map.tiles) h.update(`${t.terrain},${t.trees},${t.wild},${t.quarried};`);
  for (const layer of map.layers) h.update(new Uint8Array(layer.buffer, layer.byteOffset, layer.byteLength));
  h.update(JSON.stringify(branchPlan(map)));
  console.log(`map 1 seed ${seed}: ${h.digest('hex').slice(0, 16)} ${JSON.stringify(branchPlan(map))}`);
}
