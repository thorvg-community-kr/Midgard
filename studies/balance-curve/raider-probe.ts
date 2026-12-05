// Loads a dawn save, begins its day and prints the hardening and the first raiders' numbers as they set out.
import { readFileSync } from 'node:fs';
import { decodeTown } from '../../packages/engine/src/save-game';
import { Town } from '../../packages/engine/src/town';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { settleFoundingLevels } from '../../packages/engine/src/level-up';
import { spotVolcano } from '../../packages/engine/src/town-vision';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { hardnessNow, pressToughness } from '../../packages/engine/src/raid-progression';
import { bandPress, bandPower } from '../../packages/engine/src/band-press';
import { roundReached } from '../../packages/engine/src/battle-state';
import { foeLook } from '../../packages/engine/src/campaign-steps';
const off = Object.fromEntries(Object.keys(experimentDefaults()).map((k) => [k, false]));
setExperiments({ ...off, steps: true, odinSkills: true, merge: true, randomBirth: true, kindUpgrades: true, arena: true, sideMap: true });
const town = decodeTown(readFileSync(process.argv[2], 'utf8'), (map) => new Town(map, 176, true));
spotVolcano(town, town.map().sights()); ensureOdin(town); settleFoundingLevels(town);
for (let i = 0; i < 60 * 30; ++i) town.advance(1 / 60);
console.log('day', roundReached(town), 'hardness', hardnessNow(town).toFixed(2), 'press', bandPress(town).toFixed(2), 'power', bandPower(town).toFixed(1), 'pressTough', pressToughness(town).toFixed(2));
const by: Record<string, number[]> = {};
for (const m of town.beasts) if (m.raider && m.health > 0) {
  const k = `${m.rank}:${foeLook(town, m).body}`, r = (by[k] ??= [0, 0, 0]);
  r[0]++; r[1] += m.vigor; r[2] += m.strength;
}
for (const [k, r] of Object.entries(by)) console.log(k, 'n', r[0], 'vigor', (r[1] / r[0]).toFixed(1), 'bite', (r[2] / r[0]).toFixed(3));
