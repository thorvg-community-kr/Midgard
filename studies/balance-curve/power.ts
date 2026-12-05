// Prints the band's power (`bandPower`) at each dawn save given.
import { readFileSync } from 'node:fs';
import { decodeTown } from '../../packages/engine/src/save-game';
import { Town } from '../../packages/engine/src/town';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { settleFoundingLevels } from '../../packages/engine/src/level-up';
import { spotVolcano } from '../../packages/engine/src/town-vision';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { bandPower } from '../../packages/engine/src/band-press';
const off = Object.fromEntries(Object.keys(experimentDefaults()).map((k) => [k, false]));
setExperiments({ ...off, steps: true, odinSkills: true, merge: true, randomBirth: true, kindUpgrades: true, arena: true, sideMap: true });
for (const f of process.argv.slice(2)) {
  const town = decodeTown(readFileSync(f, 'utf8'), (map) => new Town(map, 176, true));
  spotVolcano(town, town.map().sights()); ensureOdin(town); settleFoundingLevels(town);
  console.log(f.split('/').slice(-2).join('/'), bandPower(town).toFixed(2));
}
