// Leaping strike (`leap-opener.ts`) on the Combat Simulator's engine: 12 warriors (birth lot of weapons) against
// raiders in two lines meeting, with the card at levels 0 to 3. Counts leaps per warrior a minute, leaps begun by a
// warrior that had struck within the last 3 s (leaps inside a melee), and the warriors' damage a second.
// `node studies/leap-opener/run.mjs run [--seeds=21,22,23] [--setting=lines]`
import { createCombatTown, presetSetup, type CombatSetting } from '../../apps/web/src/native/combat-simulator';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { combatItem } from '../../packages/engine/src/equipment';
import { leapOpenerTally } from '../../packages/engine/src/leap-opener';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { refreshPerks } from '../../packages/engine/src/odin-perks';
import { Calling } from '../../packages/engine/src/person';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';

setExperiments({ ...experimentDefaults(), merge: false });
import { leapOpenerRules } from '../../packages/engine/src/leap-opener';
for (const key of ['brace', 'braced', 'leapFrom', 'stand', 'seat', 'wind', 'go', 'after'] as const) {
  const v = process.argv.find((x) => x.startsWith(`--${key}=`));
  if (v) leapOpenerRules[key] = Number(v.split('=')[1]);
}
const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = (flag('seeds') ?? '21,22,23,24,25,26').split(',').map(Number),
  setting = (flag('setting') ?? 'lines') as CombatSetting;
console.log(`12 warriors vs 24 plain + 12 swarm, ${setting}, seeds ${seeds.join(',')}`);
console.log('level | leaps/warrior/min | in-melee leaps | landed | missed | dmg/s per warrior | smash share | by weapon dmg/s | raiders felled | warriors lost');
for (const level of [0, 1, 2, 3]) {
  const gaps: number[] = [];
  let lostLeapers = 0, leaperCount = 0, early = 0, smash = 0, leaps = 0, inMelee = 0, landed = 0, missed = 0, damage = 0, seconds = 0, felled = 0, lost = 0, all = 0;
  const byWeapon: Record<string, { damage: number; n: number }> = {};
  for (const seed of seeds) {
    const town = createCombatTown({ ...presetSetup('first-one'), seed, children: 12, gear: {}, odin: flag("odin") !== "0", posted: false, foes: { plain: 24, swarm: 12, brute: 0, spitter: 0 }, setting });
    const warriors = town.folk.filter((p) => !isOdin(p));
    for (const p of warriors) {
      p.calling = Calling.Warrior;
      p.inventory.fill(null);
      p.equipment = { ...p.equipment, weapon: 0, offhand: 0, tool1: 0, head: 0, body: 0 } as typeof p.equipment;
      giveBirthGear(town, p);
    }
    for (let i = 0; i < level; ++i) town.told.push('perk:units:leap');
    refreshPerks(town);
    const total = town.monsters().length;
    all += total;
    const before = { ...leapOpenerTally };
    let heard = town.nextBlow, t = 0, firstHit = -1;
    const leapers = new Set<object>(), waits = new Map<number, number>(), lastStruck = new Map<number, number>(), counted = new Set<number>();
    for (; t < 60 * 90; ++t) {
      town.advance(1 / 60, 1 / 60);
      for (const h of town.hits()) {
        if (h.serial < heard || h.onPerson) continue;
        const p = town.person(h.attacker ?? h.person);
        if (!p || isOdin(p)) continue;
        damage += h.damage / 10;
        if (firstHit < 0) firstHit = town.time;
        if (town.time - firstHit <= 6) early += h.damage / 10;
        if (h.heavy) smash += h.damage / 10;
        const w = combatItem(p)?.visual ?? 'none';
        (byWeapon[w] ??= { damage: 0, n: 0 }).damage += h.damage / 10;
        if (h.primary !== false && !(p.swing?.skill === 'opener')) lastStruck.set(p.id, town.time);
      }
      heard = town.nextBlow;
      for (const p of warriors) {
        const w = waits.get(p.id);
        if (p.swing?.skill === 'opener' && town.time >= p.swing.end - 1e-6 && !w) waits.set(p.id, town.time);
        else if (w && p.swing && !p.swing.skill && town.time - p.swing.start < 1 / 60) { gaps.push(p.swing.start - w); waits.delete(p.id); }
      }
      for (const p of warriors)
        if (p.swing?.skill === 'opener' && !counted.has(p.swing.start * 1000 + p.id)) {
          counted.add(p.swing.start * 1000 + p.id);
          leapers.add(p);
          if (town.time - (lastStruck.get(p.id) ?? -99) < 3) ++inMelee;
        }
      if (t > 120 && (!town.monsters().some((m) => m.health > 0) || !warriors.some((p) => p.health > 0))) break;
    }
    seconds += t / 60;
    for (const p of warriors) {
      const w = combatItem(p)?.visual ?? 'none';
      (byWeapon[w] ??= { damage: 0, n: 0 }).n += t / 60;
    }
    leaps += leapOpenerTally.leaps - before.leaps;
    landed += leapOpenerTally.landed - before.landed;
    missed += leapOpenerTally.missed - before.missed;
    felled += total - town.monsters().filter((m) => m.health > 0).length;
    lost += warriors.filter((p) => p.health <= 0).length;
    lostLeapers += warriors.filter((p) => p.health <= 0 && leapers.has(p)).length;
    leaperCount += leapers.size;
  }
  const weapons = Object.entries(byWeapon).map(([w, v]) => `${w} ${(v.damage / v.n).toFixed(2)}`).join(', ');
  console.log(`${level} | ${((leaps / (12 * seconds)) * 60).toFixed(2)} | ${inMelee} | ${landed} | ${missed} | ${(damage / (12 * seconds)).toFixed(3)} | ${((100 * smash) / damage).toFixed(1)}% | ${weapons} | ${felled}/${all} | ${lost}/${12 * seeds.length} (${(seconds / seeds.length).toFixed(1)} s a fight) | first 6 s dmg/warrior ${(early / (12 * seeds.length)).toFixed(2)} | leapers ${leaperCount}, lost ${lostLeapers} | after-leap wait ${(gaps.reduce((a, b) => a + b, 0) / (gaps.length || 1)).toFixed(2)} s`);
}
