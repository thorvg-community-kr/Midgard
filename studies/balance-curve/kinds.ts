// Per kind at each dawn save given: count, blows a second and health per place, with the save's own choices.
import { readFileSync } from 'node:fs';
import { decodeTown } from '../../packages/engine/src/save-game';
import { Town } from '../../packages/engine/src/town';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { settleFoundingLevels } from '../../packages/engine/src/level-up';
import { spotVolcano } from '../../packages/engine/src/town-vision';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { attackDamage, combatItem } from '../../packages/engine/src/equipment';
import { swingInterval } from '../../packages/engine/src/swing';
import { unitTypeOf } from '../../packages/engine/src/unit-types';
import { isSprout } from '../../packages/engine/src/sprouts';
import { attackReach } from '../../packages/engine/src/equipment';
const off = Object.fromEntries(Object.keys(experimentDefaults()).map((k) => [k, false]));
setExperiments({ ...off, steps: true, odinSkills: true, merge: true, randomBirth: true, kindUpgrades: true, arena: true, sideMap: true });
for (const f of process.argv.slice(2)) {
  const town = decodeTown(readFileSync(f, 'utf8'), (map) => new Town(map, 176, true));
  spotVolcano(town, town.map().sights()); ensureOdin(town); settleFoundingLevels(town);
  const by: Record<string, number[]> = {};
  for (const p of town.folk) if (isSprout(p) && p.health > 0) {
    const k = unitTypeOf(p) + ':' + (combatItem(p)?.visual ?? '-'), r = (by[k] ??= [0, 0, 0, 0]);
    r[0]++; r[1] += attackDamage(p) / swingInterval(p, town); r[2] += p.vitalityMultiplier(); r[3] += attackReach(p);
  }
  console.log(f.split('/').slice(-2).join('/'), town.told.filter((e) => e.startsWith('perk:units')).map((e) => e.slice(11)).join(','));
  for (const [k, r] of Object.entries(by)) console.log('  ', k.padEnd(16), 'n', r[0], 'dps/place', (r[1] / r[0]).toFixed(2), 'hp/place', (r[2] / r[0]).toFixed(2), 'reach', (r[3] / r[0]).toFixed(2));
}
