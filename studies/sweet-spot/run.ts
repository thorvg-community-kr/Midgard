// Sweet-spot damage (`sweet-spot.ts`) on the Combat Simulator's engine: warriors, breakers and workers with Odin against
// raiders, two lines meeting and surrounded, seeds 5 and 11. Prints the mean multiplier and the share of clean, solid
// and glancing landings per shape (1.00 keeps the old damage). `node studies/sweet-spot/run.mjs run [--seeds=5,11]`
import { createCombatTown, presetSetup, type CombatSetting } from '../../apps/web/src/native/combat-simulator';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { refreshPerks } from '../../packages/engine/src/odin-perks';
import { Calling } from '../../packages/engine/src/person';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';
import { sweetSpotTally } from '../../packages/engine/src/sweet-spot';

setExperiments({ ...experimentDefaults(), merge: false });
const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = (flag('seeds') ?? '5,11').split(',').map(Number),
  callings = [Calling.Warrior, Calling.Warrior, Calling.Warrior, Calling.Traveller, Calling.Settler];
for (const setting of ['lines', 'surrounded'] as CombatSetting[])
  for (const seed of seeds)
    for (const leap of [0, 3]) {
      const town = createCombatTown({ ...presetSetup('first-one'), seed, children: 20, gear: {}, odin: true, posted: false, foes: { plain: 30, swarm: 20, brute: 4, spitter: 0 }, setting });
      town.folk.filter((p) => !isOdin(p)).forEach((p, i) => {
        p.calling = callings[i % callings.length];
        p.inventory.fill(null);
        p.equipment = { ...p.equipment, weapon: 0, offhand: 0, tool1: 0, head: 0, body: 0 } as typeof p.equipment;
        giveBirthGear(town, p);
      });
      for (let i = 0; i < leap; ++i) town.told.push('perk:units:leap');
      refreshPerks(town);
      for (let t = 0; t < 60 * 90; ++t) {
        town.advance(1 / 60, 1 / 60);
        if (t > 120 && !town.monsters().some((m) => m.health > 0)) break;
      }
    }
console.log('shape | blows | mean multiplier | clean | solid | glancing');
for (const [kind, t] of Object.entries(sweetSpotTally))
  console.log(`${kind} | ${t!.n} | ${(t!.sum / t!.n).toFixed(3)} | ${((100 * t!.clean) / t!.n).toFixed(0)}% | ${((100 * t!.solid) / t!.n).toFixed(0)}% | ${((100 * t!.glancing) / t!.n).toFixed(0)}%`);
