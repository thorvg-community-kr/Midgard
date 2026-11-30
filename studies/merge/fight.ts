// What a tier is worth in a fight, on the Combat Simulator's engine: the same raiders against 16 of the first tier, 4
// of the second and 1 of the third, warriors with wooden swords and shields (or archers) in a posted line, Odin
// standing apart. Each side's worth is counted in first-tier units: a unit's share of its health times 4^(tier - 1).
// `node studies/merge/run.mjs fight [--factor=4.5,20] [--speed=0.5] [--picks=2] [--hard=1,4] [--setting=lines]`
// `--hard` lists the raiders' toughness against a first-minute raider (health and bite, as `hardness` raises them):
// a wave that sixteen of the first tier beat with no loss tells the tiers nothing.
import { createCombatTown, presetSetup, type CombatSetting } from '../../apps/web/src/native/combat-simulator';
import { setExperiments } from '../../packages/engine/src/experiments';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { refreshPerks } from '../../packages/engine/src/odin-perks';
import { Calling } from '../../packages/engine/src/person';
import { mergeRules } from '../../packages/engine/src/sprout-merge';
import { tierRules } from '../../packages/engine/src/sprout-rules';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';

setExperiments({ merge: true });
const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  hards = (flag('hard') ?? '1,4').split(',').map(Number),
  setting = (flag('setting') ?? 'lines') as CombatSetting,
  quiet = args.includes('--quiet');
if (flag('factor')) {
  const [two, three] = flag('factor')!.split(',').map(Number);
  mergeRules.health[2] = mergeRules.blow[2] = two;
  mergeRules.health[3] = mergeRules.blow[3] = three;
}
if (flag('speed') !== undefined) tierRules.speed = Number(flag('speed'));
if (flag('picks') !== undefined) tierRules.picks = Number(flag('picks'));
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
console.log(`tier factors 2: x${mergeRules.health[2]}  3: x${mergeRules.health[3]}, speed +${tierRules.speed}, picks ${tierRules.picks} a tier, ${setting}`);
// Summed over every fight: worth kept and the share of the raiders felled, by side.
const totals = sides.map(() => ({ kept: 0, felled: 0, seconds: 0, fights: 0 }));
for (const hard of hards)
  for (const [kind, calling] of kinds)
    for (const wave of waves)
      for (const seed of [21, 22, 23]) {
        const row: string[] = [];
        sides.forEach((side, s) => {
          const town = createCombatTown({ ...presetSetup('first-one'), seed, children: side.count, gear: {}, odin: false, posted: true, foes: wave.foes, setting });
          for (const p of town.folk) {
            if (isOdin(p)) continue;
            p.calling = calling;
            p.inventory.fill(null);
            p.equipment = { ...p.equipment, weapon: 0, offhand: 0, tool1: 0, head: 0, body: 0 } as typeof p.equipment;
            giveBirthGear(town, p);
            p.level = side.tier;
          }
          refreshPerks(town);
          for (const m of town.monsters()) {
            m.health *= hard;
            m.vigor *= hard;
            m.strength *= hard;
          }
          const ours = () => town.folk.filter((p) => !isOdin(p) && p.health > 0),
            worth = () => ours().reduce((n, p) => n + Math.min(1, p.health) * 4 ** (p.level - 1), 0),
            all = town.monsters().length,
            foes = () => town.monsters().filter((m) => m.health > 0 && !m.insideLair).length;
          let t = 0;
          for (; t < 60 * 120; ++t) {
            town.advance(1 / 60, 1 / 60);
            if (t > 120 && (!foes() || !ours().length)) break;
          }
          const total = totals[s];
          total.kept += worth() / 16;
          total.felled += 1 - foes() / all;
          total.seconds += t / 60;
          ++total.fights;
          row.push(`T${side.tier}x${side.count}: left ${String(foes()).padStart(3)} worth ${worth().toFixed(1).padStart(4)} ${(t / 60).toFixed(0).padStart(3)}s`);
        });
        if (!quiet) console.log(`x${hard} ${kind.padEnd(7)} ${wave.name.padEnd(9)} s${seed} | ${row.join(' | ')}`);
      }
totals.forEach((total, s) =>
  console.log(`T${sides[s].tier}x${sides[s].count}: worth kept ${((total.kept / total.fights) * 100).toFixed(0)}%, raiders felled ${((total.felled / total.fights) * 100).toFixed(0)}%, ${(total.seconds / total.fights).toFixed(0)} s a fight`));
