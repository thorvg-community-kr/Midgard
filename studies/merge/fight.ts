// What a tier is worth in a fight, on the Combat Simulator's engine: the same raiders against 16 of the first tier, 4
// of the second and 1 of the third, warriors with wooden swords and shields in a posted line, Odin standing apart.
// `node studies/merge/run.mjs fight`
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { setExperiments } from '../../packages/engine/src/experiments';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { refreshPerks } from '../../packages/engine/src/odin-perks';
import { Calling } from '../../packages/engine/src/person';
import { mergeRules } from '../../packages/engine/src/sprout-merge';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';

setExperiments({ merge: true });
const args = process.argv.slice(2),
  factor = args.find((a) => a.startsWith('--factor='))?.slice(9);
if (factor) {
  const [two, three] = factor.split(',').map(Number);
  mergeRules.health[2] = mergeRules.blow[2] = two;
  mergeRules.health[3] = mergeRules.blow[3] = three;
}
const sides = [
  { tier: 1, count: 16 },
  { tier: 2, count: 4 },
  { tier: 3, count: 1 },
];
const waves = [
  { name: 'swarm 150', foes: { plain: 0, swarm: 150, brute: 0, spitter: 0 } },
  { name: 'plain 40', foes: { plain: 40, swarm: 0, brute: 0, spitter: 0 } },
  { name: 'mixed 90', foes: { plain: 30, swarm: 50, brute: 10, spitter: 0 } },
  { name: 'brutes 16', foes: { plain: 0, swarm: 0, brute: 16, spitter: 0 } },
];
const kinds: [string, Calling][] = [['warrior', Calling.Warrior], ['archer', Calling.Ranger]];
console.log(`tier factors 2: x${mergeRules.health[2]}  3: x${mergeRules.health[3]}`);
for (const [kind, calling] of kinds)
  for (const wave of waves)
    for (const seed of [21, 22, 23]) {
      const row: string[] = [];
      for (const side of sides) {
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
        row.push(`T${side.tier}x${side.count}: foes left ${String(foes()).padStart(2)} worth left ${worth().toFixed(1).padStart(5)} ${(t / 60).toFixed(0).padStart(3)}s`);
      }
      console.log(`${kind.padEnd(7)} ${wave.name.padEnd(9)} s${seed} | ${row.join(' | ')}`);
    }
