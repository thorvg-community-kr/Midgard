// One against one on the Combat Simulator's engine, with the raiders of each campaign day: for every fighting kind of
// tree child (a warrior by weapon, an archer, a fire, ice and lightning mage) at tier 1 and 2, with the day jump's cards
// (`daySetups`), the seconds it takes to fell one raider of each rank as that day sends it (its health, vigor and bite
// sampled from the day's own battle), and the seconds that raider takes to fell it. Each is timed from the first blow
// with the other side kept whole, so the two are separate measures; the family's chill and burn are not in it.
// Also prints, per day, raiders afield at the battle's height against the set-up's fighters.
//   node studies/symmetry/run.mjs duel [--days=1,5,9] [--tier=1,2]
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { isOdin } from '../../packages/engine/src/odin-identity';
import { choosePerk, refreshPerks } from '../../packages/engine/src/odin-perks';
import { Calling, type Monster, type Person } from '../../packages/engine/src/person';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';
import { varietyOf, warriorVarietyOf } from '../../packages/engine/src/kind-varieties';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { daySetups, startAtDay } from '../../packages/engine/src/day-start';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { beginDay } from '../../packages/engine/src/raid-rounds';
import { isFighterType } from '../../packages/engine/src/unit-types';
import { isSprout } from '../../packages/engine/src/sprouts';

const off = Object.fromEntries(Object.keys(experimentDefaults()).map((k) => [k, false]));
setExperiments({ ...off, steps: true, odinSkills: true, merge: true, kindUpgrades: true, arena: true });
const args = process.argv.slice(2),
  flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1],
  days = (flag('days') ?? '1,2,3,4,5,6,7,8,9').split(',').map(Number),
  tiers = (flag('tier') ?? '1,2').split(',').map(Number);
const ranks: [string, MonsterRank, string][] = [
  ['swarm', MonsterRank.Swarmer, 'swarm'], ['grunt', MonsterRank.Grunt, 'plain'],
  ['brute', MonsterRank.Brute, 'brute'], ['ranged', MonsterRank.Spitter, 'spitter'],
];
const kinds: [string, Calling, (town: ReturnType<typeof createCombatTown>, p: Person) => boolean][] = [
  ['sword', Calling.Warrior, (_t, p) => warriorVarietyOf(p) === 'sword'],
  ['axe', Calling.Warrior, (_t, p) => warriorVarietyOf(p) === 'axe'],
  ['spear', Calling.Warrior, (_t, p) => warriorVarietyOf(p) === 'spear'],
  ['maul', Calling.Warrior, (_t, p) => warriorVarietyOf(p) === 'maul'],
  ['archer', Calling.Ranger, (t, p) => varietyOf(t, p) === 'archer'],
  ['fire', Calling.Mage, (t, p) => varietyOf(t, p) === 'fire'],
  ['ice', Calling.Mage, (t, p) => varietyOf(t, p) === 'ice'],
  ['light', Calling.Mage, (t, p) => varietyOf(t, p) === 'lightning'],
];
type Sample = { health: number; vigor: number; strength: number; n: number };
/** The day's raiders by rank, as they set out, and the most afield in its first 60 s of battle. */
function sampleDay(day: number): { by: Map<MonsterRank, Sample>; afield: number; fighters: number } {
  const town = newOdinTown(5);
  startAtDay(town, day);
  const by = new Map<MonsterRank, Sample>(), seen = new Set<Monster>();
  let afield = 0;
  let first = -1;
  for (let t = 0; t < 60 * 400 && (first < 0 || t < first + 60 * 60); ++t) {
    town.advance(1 / 60);
    if (first < 0) { if (beginDay(town) || town.beasts.some((m) => m.raider)) first = t; else continue; }
    let live = 0;
    for (const m of town.beasts) {
      if (!m.raider || m.health <= 0 || m.rank === MonsterRank.Guardian) continue;
      ++live;
      if (seen.has(m)) continue;
      seen.add(m);
      const s = by.get(m.rank) ?? { health: 0, vigor: 0, strength: 0, n: 0 };
      s.health += m.vigor; s.vigor += m.vigor; s.strength += m.strength; ++s.n;
      by.set(m.rank, s);
    }
    afield = Math.max(afield, live);
  }
  const fighters = town.folk.filter((p) => isSprout(p) && p.health > 0 && isFighterType(p)).length;
  return { by, afield, fighters };
}
function duel(day: number, tier: number, kind: (typeof kinds)[number], rank: MonsterRank, foe: Sample, childDies: boolean): number {
  for (let seed = 1; seed < 400; ++seed) {
    const foes = { plain: 0, swarm: 0, brute: 0, spitter: 0 } as Record<string, number>;
    foes[ranks.find((r) => r[1] === rank)![2]] = 1;
    const town = createCombatTown({ ...presetSetup('first-one'), seed, children: 1, gear: {}, odin: false, posted: true, foes: foes as never, setting: 'lines' });
    const p = town.folk.find((q) => !isOdin(q))!;
    p.calling = kind[1];
    p.inventory.fill(null);
    p.equipment = { ...p.equipment, weapon: 0, offhand: 0, tool1: 0, head: 0, body: 0 } as typeof p.equipment;
    giveBirthGear(town, p);
    if (!kind[2](town, p)) continue;
    for (const id of daySetups[day - 1].perks) choosePerk(town, id, false);
    p.level = tier;
    refreshPerks(town);
    giveBirthGear(town, p);
    const m = town.monsters()[0];
    m.health = foe.health / foe.n; m.vigor = foe.vigor / foe.n; m.strength = foe.strength / foe.n;
    const pHealth = p.health, mHealth = m.health;
    let start = -1;
    for (let t = 0; t < 60 * 90; ++t) {
      town.advance(1 / 60, 1 / 60);
      if (start < 0 && (p.health < pHealth || m.health < mHealth)) start = t;
      if (childDies) { m.health = mHealth; if (p.health <= 0) return (t - start) / 60; }
      else { p.health = pHealth; if (m.health <= 0) return (t - start) / 60; }
    }
    return Infinity;
  }
  return NaN;
}
const show = (s: number) => (Number.isFinite(s) ? s.toFixed(1) : '  --').padStart(5);
for (const day of days) {
  const { by, afield, fighters } = sampleDay(day);
  console.log(`day ${day}: most afield in 60 s ${afield}, fighters at dawn ${fighters}; raiders ` +
    ranks.map(([n, r]) => { const s = by.get(r); return s ? `${n} hp ${(s.health / s.n).toFixed(1)} bite ${(s.strength / s.n).toFixed(3)} (${s.n})` : `${n} none`; }).join(', '));
  for (const tier of tiers) {
    console.log(`  tier ${tier}: kind   ` + ranks.map(([n]) => `${n.padEnd(5)} kill/die`).join('  '));
    for (const kind of kinds) {
      const cells = ranks.map(([, r]) => {
        const s = by.get(r);
        if (!s) return '    -/-    ';
        return `${show(duel(day, tier, kind, r, s, false))}/${show(duel(day, tier, kind, r, s, true))}`;
      });
      console.log(`    ${kind[0].padEnd(7)} ${cells.join('  ')}`);
    }
  }
}
