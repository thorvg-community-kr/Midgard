// Prints what each earned dawn save holds: tree children by kind and tier, room, Odin's level and choices.
import { readFileSync } from 'node:fs';
import { decodeTown } from '../../packages/engine/src/save-game';
import { Town } from '../../packages/engine/src/town';
import { ensureOdin, odinOf } from '../../packages/engine/src/odin-player';
import { settleFoundingLevels } from '../../packages/engine/src/level-up';
import { spotVolcano } from '../../packages/engine/src/town-vision';
import { isSprout, sproutRoom } from '../../packages/engine/src/sprouts';
import { sproutTier } from '../../packages/engine/src/sprout-merge';
import { unitTypeOf } from '../../packages/engine/src/unit-types';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
const off = Object.fromEntries(Object.keys(experimentDefaults()).map((k) => [k, false]));
setExperiments({ ...off, steps: true, odinSkills: true, merge: true, randomBirth: true, kindUpgrades: true, arena: true, sideMap: true });
for (const f of process.argv.slice(2)) {
  const town = decodeTown(readFileSync(f, 'utf8'), (map) => new Town(map, 176, true));
  spotVolcano(town, town.map().sights()); ensureOdin(town); settleFoundingLevels(town);
  const kids = town.folk.filter((p) => isSprout(p) && p.health > 0), by: Record<string, number[]> = {};
  let eq = 0;
  for (const p of kids) { const k = unitTypeOf(p); (by[k] ??= [0, 0, 0]); by[k][sproutTier(p) - 1]++; eq += 3 ** (sproutTier(p) - 1); }
  const perks = town.told.filter((e) => e.startsWith('perk:')).length, train = town.told.filter((e) => e.startsWith('train:')).length;
  console.log(f.split('/').pop(), 'kids', kids.length, 'tier1-equivalents', eq, JSON.stringify(by), 'room', sproutRoom(town), 'L', odinOf(town)!.level, 'perks', perks, 'train', train, 'gods', town.told.filter((e) => e.startsWith('aesir')).join(' '), 'wood', Math.round(town.stock().wood), 'stone', Math.round(town.stock().stone));
}
