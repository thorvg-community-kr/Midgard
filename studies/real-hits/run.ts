// Raiders' blows land only on whom they reach (`foe-strikes.ts`). On the Combat Simulator's engine, before (every blow
// and shot at once) against after: (1) a held line of 12 tree children against 30 raiders with shooters, kept whole so
// the line stands, their damage taken a second; (2) Odin alone walking sideways in front of shooters. Hits and misses,
// shots in flight at most and the tick's cost. `node studies/real-hits/run.mjs run [--seeds=21,22,23]`
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { foeStrikeSwitch, foeStrikeTally } from '../../packages/engine/src/foe-strikes';
import { isOdin, odinOf } from '../../packages/engine/src/odin-identity';
import { point } from '../../packages/engine/src/geometry';
import { shotStrikeSwitch, swingTally } from '../../packages/engine/src/swing';
import { Calling } from '../../packages/engine/src/person';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';

setExperiments({ ...experimentDefaults(), merge: false });
const args = process.argv.slice(2),
  flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1],
  seeds = (flag('seeds') ?? '21,22,23,24').split(',').map(Number);

function line(seed: number, real: boolean) {
  foeStrikeSwitch.real = real;
  const town = createCombatTown({ ...presetSetup('first-one'), seed, children: 12, gear: {}, odin: false, posted: true,
    foes: { plain: 18, swarm: 6, brute: 2, spitter: 4 }, setting: 'lines' });
  const folk = town.folk.filter((p) => !isOdin(p));
  let heard = town.nextBlow, taken = 0, ranged = 0, melee = 0, fighting = 0, cost = 0;
  for (let t = 0; t < 60 * 40; ++t) {
    for (const p of folk) p.health = 1;
    const a = performance.now();
    town.advance(1 / 60, 1 / 60);
    cost += performance.now() - a;
    let any = false;
    for (const h of town.hits()) {
      if (h.serial < heard || !h.onPerson) continue;
      taken += h.damage / 100;
      if (h.ranged) ++ranged;
      else ++melee;
      any = true;
    }
    heard = town.nextBlow;
    if (any || fighting) ++fighting;
  }
  return { taken, seconds: fighting / 60, ranged, melee, cost: cost / (60 * 40), tally: { ...foeStrikeTally(town) } };
}
function walker(seed: number, real: boolean) {
  foeStrikeSwitch.real = real;
  const town = createCombatTown({ ...presetSetup('first-one'), seed, children: 0, gear: {}, odin: true, posted: false,
    foes: { plain: 0, swarm: 0, brute: 0, spitter: 8 }, setting: 'lines' });
  const odin = odinOf(town)!, start = { ...odin.position };
  let heard = town.nextBlow, hits = 0;
  for (let t = 0; t < 60 * 30; ++t) {
    odin.health = 1;
    // Sideways at his pace, three tiles each way.
    const u = (t / 60) * 1.7, k = u % 12, off = k < 6 ? k - 3 : 9 - k;
    const at = point(start.x + off * 0.7, start.y - off * 0.7);
    if (town.grid.walkable(at)) odin.position = at;
    town.advance(1 / 60, 1 / 60);
    for (const h of town.hits()) if (h.serial >= heard && h.onPerson && h.ranged) ++hits;
    heard = town.nextBlow;
  }
  return { hits, tally: { ...foeStrikeTally(town) } };
}
for (const real of [false, true]) {
  let taken = 0, seconds = 0, ranged = 0, melee = 0, cost = 0, sh = 0, sm = 0, bh = 0, bm = 0, most = 0, wh = 0, wsh = 0, wsm = 0;
  for (const seed of seeds) {
    const r = line(seed, real);
    taken += r.taken; seconds += r.seconds; ranged += r.ranged; melee += r.melee; cost += r.cost;
    sh += r.tally.shotHits; sm += r.tally.shotMisses; bh += r.tally.blowHits; bm += r.tally.blowMisses; most = Math.max(most, r.tally.shotsMost);
    const w = walker(seed, real);
    wh += w.hits; wsh += w.tally.shotHits; wsm += w.tally.shotMisses;
  }
  console.log(`${real ? 'after ' : 'before'} | held line: damage taken ${(taken / seconds).toFixed(3)}/s over ${(seconds / seeds.length).toFixed(0)} s, hits ${melee} melee ${ranged} ranged; ` +
    `shots ${sh} hit ${sm} missed (${((100 * sm) / Math.max(1, sh + sm)).toFixed(1)}%), blows ${bh} hit ${bm} missed (${((100 * bm) / Math.max(1, bh + bm)).toFixed(1)}%), ` +
    `in flight at most ${most}, tick ${(cost / seeds.length).toFixed(3)} ms | Odin walking: ranged hits on him ${wh}, shots ${wsh} hit ${wsm} missed (${((100 * wsm) / Math.max(1, wsh + wsm)).toFixed(1)}%)`);
}

// Our side's shots (2026-12-05, later): led at where their mark will be and taking whoever is there, against homing.
function ours(seed: number, homing: boolean, setting: 'lines' | 'surrounded') {
  shotStrikeSwitch.homing = homing;
  foeStrikeSwitch.real = true;
  const town = createCombatTown({ ...presetSetup('first-one'), seed, children: 18, gear: {}, odin: false, posted: true,
    foes: { plain: 16, swarm: 16, brute: 2, spitter: 2 }, setting });
  const folk = town.folk.filter((p) => !isOdin(p));
  folk.forEach((p, i) => {
    p.calling = i < 6 ? Calling.Warrior : i % 2 ? Calling.Ranger : Calling.Mage;
    p.inventory.fill(null);
    p.equipment = { ...p.equipment, weapon: 0, offhand: 0, tool1: 0, head: 0, body: 0 } as typeof p.equipment;
    giveBirthGear(town, p);
  });
  const shooters = new Set(folk.slice(6).map((p) => p.id));
  let heard = town.nextBlow, damage = 0, t = 0;
  for (; t < 60 * 40; ++t) {
    for (const p of folk) p.health = 1;
    town.advance(1 / 60, 1 / 60);
    for (const h of town.hits()) if (h.serial >= heard && !h.onPerson && h.ranged && shooters.has(h.attacker ?? h.person)) damage += h.damage / 10;
    heard = town.nextBlow;
    if (t > 120 && !town.monsters().some((m) => m.health > 0)) break;
  }
  const tally = swingTally(town);
  return { damage, seconds: t / 60, hits: tally.shotHits, misses: tally.shotMisses };
}
for (const setting of ['lines', 'surrounded'] as const)
  for (const homing of [true, false]) {
    let damage = 0, seconds = 0, hits = 0, misses = 0;
    for (const seed of seeds) {
      const r = ours(seed, homing, setting);
      damage += r.damage; seconds += r.seconds; hits += r.hits; misses += r.misses;
    }
    console.log(`ours ${setting} ${homing ? 'homing (before)' : 'led (after)    '} | ranged damage ${(damage / seconds).toFixed(2)}/s, shots ${hits} hit ${misses} missed (${((100 * misses) / Math.max(1, hits + misses)).toFixed(1)}%)`);
  }
shotStrikeSwitch.homing = false;
