// Odin's new skills, runes and the training ground's upgrades judged quickly on the Combat Simulator's engine (the
// user, 2026-12-02: "probably reuse the Combat Simulator's code to evaluate them quickly and move on"): the same seeded
// fight, Odin fighting with twelve tree children against a mixed group twice as tough as the first minute's, with each
// one off and at each of its levels: the share of the raiders felled, the seconds, the tree children lost and Odin's
// lowest health. `node studies/defence/run.mjs ../odin-skills2/fight`
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { setExperiments } from '../../packages/engine/src/experiments';
import { isOdin, odinOf } from '../../packages/engine/src/odin-identity';
import { refreshPerks } from '../../packages/engine/src/odin-perks';

setExperiments({ odinSkills: true, merge: false, randomBirth: false });
const rows: [string, string, number][] = [
  ['nothing', '', 0],
  ...[1, 2, 3].map((n) => ['chain lightning', 'odinskill:chain', n] as [string, string, number]),
  ...[1, 3, 5].map((n) => ['ravens', 'odinskill:ravens', n] as [string, string, number]),
  ...[1, 3, 5].map((n) => ['Geri and Freki', 'odinskill:wolves', n] as [string, string, number]),
  ...[1, 3].map((n) => ['the Valkyrie', 'odinskill:valkyrie', n] as [string, string, number]),
  ...[2, 5].map((n) => ['rune of attack speed', 'rune:quick', n] as [string, string, number]),
  ...[3].map((n) => ['rune of might', 'rune:might', n] as [string, string, number]),
  ...[3].map((n) => ['trained health and blows', 'train-both', n] as [string, string, number]),
];
for (const [name, id, level] of rows) {
  let felled = 0, seconds = 0, lost = 0, low = 0;
  for (const seed of [21, 22, 23]) {
    const town = createCombatTown({ ...presetSetup('first-one'), seed, children: 12, gear: {}, odin: true, posted: false,
      foes: { plain: 30, swarm: 40, brute: 6, spitter: 4 } });
    for (let i = 0; i < level; ++i)
      if (id === 'train-both') town.told.push('train:units:health', 'train:units:blow');
      else town.told.push('perk:' + id);
    refreshPerks(town);
    for (const m of town.monsters()) {
      m.health *= 2;
      m.vigor *= 2;
      m.strength *= 2;
    }
    const odin = odinOf(town)!, all = town.monsters().length,
      ours = () => town.folk.filter((p) => !isOdin(p) && p.health > 0).length, start = ours(),
      foes = () => town.monsters().filter((m) => m.health > 0 && !m.insideLair).length;
    let t = 0, lowest = 1;
    for (; t < 60 * 90; ++t) {
      town.advance(1 / 60, 1 / 60);
      lowest = Math.min(lowest, Math.max(0, odin.health));
      if (t > 120 && (!foes() || !ours())) break;
    }
    felled += 1 - foes() / all;
    seconds += t / 60;
    lost += start - ours();
    low += lowest;
  }
  console.log(`${(name + (level ? ' ' + level : '')).padEnd(28)} felled ${((felled / 3) * 100).toFixed(0).padStart(3)}%  ${(seconds / 3).toFixed(0).padStart(3)} s  children lost ${(lost / 3).toFixed(1).padStart(4)}  Odin lowest ${((low / 3) * 100).toFixed(0)}%`);
}
