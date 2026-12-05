// At each dawn save given: rocks of stone in play standing and quarried, miners and woodcutters, the stores.
import { readFileSync } from 'node:fs';
import { decodeTown } from '../../packages/engine/src/save-game';
import { Town } from '../../packages/engine/src/town';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { settleFoundingLevels } from '../../packages/engine/src/level-up';
import { spotVolcano } from '../../packages/engine/src/town-vision';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { deposit } from '../../packages/engine/src/mining';
import { playArea } from '../../packages/engine/src/play-area';
import { workerVarietyOf } from '../../packages/engine/src/kind-varieties';
const off = Object.fromEntries(Object.keys(experimentDefaults()).map((k) => [k, false]));
setExperiments({ ...off, steps: true, odinSkills: true, merge: true, randomBirth: true, kindUpgrades: true, arena: true, sideMap: true });
for (const f of process.argv.slice(2)) {
  const town = decodeTown(readFileSync(f, 'utf8'), (map) => new Town(map, 176, true));
  spotVolcano(town, town.map().sights()); ensureOdin(town); settleFoundingLevels(town);
  const map = town.world, area = playArea(map);
  let standing = 0, quarried = 0;
  for (let y = 0; y < map.height(); ++y) for (let x = 0; x < map.width(); ++x)
    if (area.inside[y * map.width() + x] && deposit(map, x, y)) map.at(x, y).quarried ? ++quarried : ++standing;
  const v: Record<string, number> = {};
  for (const p of town.folk) if (p.health > 0) { const k = workerVarietyOf(p); if (k) v[k] = (v[k] ?? 0) + 1; }
  console.log(f.split('/').slice(-2).join('/'), 'rocks', standing, 'quarried', quarried, JSON.stringify(v), 'wood', Math.round(town.stock().wood), 'stone', Math.round(town.stock().stone));
}
