// What merged skills (`kindUpgrades`) add in a fight, on the Combat Simulator's engine: the same raiders against 4 of
// the second tier and 1 of the third of each fighting kind, in a posted line, Odin standing apart, with the switch off
// and on; the skills cast and the enemies they struck. `node studies/kind-gear/run.mjs fight`
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { kindSkillTally } from '../../packages/engine/src/kind-skills';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { refreshPerks } from '../../packages/engine/src/odin-perks';
import { Calling } from '../../packages/engine/src/person';
import { mergeRules } from '../../packages/engine/src/sprout-merge';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';

const only = (on: Record<string, boolean>) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((k) => [k, false])), merge: true, ...on });
const args = process.argv.slice(2),
  factor = args.find((a) => a.startsWith('--factor='))?.slice(9);
if (factor) {
  const [two, three] = factor.split(',').map(Number);
  mergeRules.health[2] = mergeRules.blow[2] = two;
  mergeRules.health[3] = mergeRules.blow[3] = three;
}
const sides = [
  { tier: 2, count: 4, skills: false },
  { tier: 2, count: 4, skills: true },
  { tier: 3, count: 1, skills: false },
  { tier: 3, count: 1, skills: true },
];
const waves = [
  { name: 'swarm 150', foes: { plain: 0, swarm: 150, brute: 0, spitter: 0 } },
  { name: 'plain 40', foes: { plain: 40, swarm: 0, brute: 0, spitter: 0 } },
  { name: 'mixed 90', foes: { plain: 30, swarm: 50, brute: 10, spitter: 0 } },
  { name: 'brutes 16', foes: { plain: 0, swarm: 0, brute: 16, spitter: 0 } },
];
const kinds: [string, Calling][] = [['warrior', Calling.Warrior], ['breaker', Calling.Traveller], ['archer', Calling.Ranger], ['mage', Calling.Mage]];
for (const [kind, calling] of kinds)
  for (const wave of waves)
    for (const seed of [21, 22]) {
      const row: string[] = [];
      for (const side of sides) {
        only({ kindUpgrades: side.skills });
        const before = { ...kindSkillTally };
        const town = createCombatTown({ ...presetSetup('first-one'), seed, children: side.count, gear: {}, odin: false, posted: true, foes: wave.foes, setting: 'lines' });
        for (const p of town.folk) {
          if (isOdin(p)) continue;
          p.calling = calling;
          p.inventory.fill(null);
          p.equipment = { ...p.equipment, weapon: 0, offhand: 0, tool1: 0, head: 0, body: 0 } as typeof p.equipment;
          giveBirthGear(town, p);
          p.level = side.tier;
        }
        refreshPerks(town);
        const ours = () => town.folk.filter((p) => !isOdin(p) && p.health > 0),
          worth = () => ours().reduce((n, p) => n + p.health * 4 ** (p.level - 1), 0),
          foes = () => town.monsters().filter((m) => m.health > 0 && !m.insideLair).length;
        let t = 0;
        for (; t < 60 * 120; ++t) {
          town.advance(1 / 60, 1 / 60);
          if (t > 120 && (!foes() || !ours().length)) break;
        }
        row.push(`T${side.tier}x${side.count}${side.skills ? '+sk' : '   '}: cast ${String(kindSkillTally.casts - before.casts).padStart(3)} struck ${String(kindSkillTally.struck - before.struck).padStart(3)} foes left ${String(foes()).padStart(2)} worth left ${worth().toFixed(1).padStart(5)} ${(t / 60).toFixed(0).padStart(3)}s`);
      }
      console.log(`${kind.padEnd(7)} ${wave.name.padEnd(9)} s${seed} | ${row.join(' | ')}`);
    }
