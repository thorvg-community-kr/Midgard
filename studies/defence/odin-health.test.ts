// Odin's health in numbers: what a first raider's bite takes, how fast he mends standing and by a fire, and how long he
// lasts in a ring of the stream's raiders. Run: npx vitest run --config studies/defence/vitest.config.ts studies/defence/odin-health.test.ts
import { it } from 'vitest';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { Saga, sagaState } from '../../packages/engine/src/gate-seals';
import { point } from '../../packages/engine/src/geometry';
import { campfireRules } from '../../packages/engine/src/campfire';

function quiet(seed = 5) {
  setInvasionDials({ stream: false });
  const town = newOdinTown(seed), odin = odinOf(town)!;
  town.beasts.length = 0;
  return { town, odin };
}
/** Raiders of these ranks set round Odin, each a little apart. */
function ring(town: ReturnType<typeof newOdinTown>, ranks: MonsterRank[]) {
  const odin = odinOf(town)!, group = sendRanks(town, 0, ranks);
  group.forEach((m, i) => {
    const a = (i / group.length) * Math.PI * 2;
    m.position = town.grid.nearestWalkable(point(odin.position.x + Math.cos(a) * 0.9, odin.position.y + Math.sin(a) * 0.9));
    m.path = [];
  });
  return group;
}

it('measures Odin hurt', () => {
  {
    const { town, odin } = quiet();
    console.log('odin level', odin.level, 'vitality', odin.vitalityMultiplier().toFixed(3));
    const [m] = ring(town, [MonsterRank.Grunt]);
    console.log('first raider: health', m.health, 'strength', m.strength);
    const bites: number[] = [];
    let last = odin.health, t = 0, kept = true;
    // Odin standing apart: he strikes back, so he kills it; count the bites he took until then.
    for (; t < 60 && m.health > 0; t += 1 / 60) {
      town.advance(1 / 60);
      if (odin.health < last - 1e-5) bites.push(last - odin.health);
      last = odin.health;
    }
    kept = m.health > 0;
    console.log(`grunt vs Odin: ${bites.length} bites, each ${bites.map((b) => (b * 100).toFixed(1) + '%').join(' ')}; raider dead after ${t.toFixed(2)}s: ${!kept}`);
  }
  {
    // The bite rate alone: a grunt Odin cannot kill (his blows turned off by making it tough).
    const { town, odin } = quiet();
    const [m] = ring(town, [MonsterRank.Grunt]);
    m.health = 1e6;
    let t = 0, last = odin.health, bites = 0, first = -1;
    for (; t < 600 && sagaState(town) !== Saga.Fallen; t += 1 / 60) {
      town.advance(1 / 60);
      if (odin.health < last - 1e-5) { ++bites; if (first < 0) first = t; }
      last = odin.health;
    }
    console.log(`one unkillable grunt: Odin fell after ${t.toFixed(1)}s, ${bites} bites, ${(bites / (t - first)).toFixed(2)} bites/s`);
  }
  for (const rank of [MonsterRank.Brute, MonsterRank.Swarmer, MonsterRank.Spitter]) {
    const { town, odin } = quiet();
    const [m] = ring(town, [rank]);
    m.health = 1e6;
    let t = 0, last = odin.health;
    const bites: number[] = [];
    for (; t < 30; t += 1 / 60) {
      town.advance(1 / 60);
      if (odin.health < last - 1e-5) bites.push(last - odin.health);
      last = odin.health;
    }
    console.log(`${MonsterRank[rank]}: ${bites.length} bites in 30s, each about ${((bites[0] ?? 0) * 100).toFixed(2)}%`);
  }
  {
    // The real stream, Odin alone where he begins, never moved: how long the run lasts if the player does nothing.
    resetInvasionDials();
    const town = newOdinTown(5), odin = odinOf(town)!;
    let t = 0, low = 1;
    for (; t < 3600 && sagaState(town) !== Saga.Fallen; t += 0.1) {
      town.advance(0.1);
      low = Math.min(low, odin.health);
      if (Math.round(t * 10) % 1200 === 0) console.log(`  t=${t.toFixed(0)}s Odin ${(odin.health * 100).toFixed(0)}% felled ${town.chronicle.monstersSlain} raiders ${town.beasts.filter((m) => m.raider && m.health > 0).length}`);
    }
    console.log(`stream, Odin alone and idle: ${sagaState(town) === Saga.Fallen ? 'fell' : 'stands'} at ${t.toFixed(0)}s, felled ${town.chronicle.monstersSlain}, lowest ${(low * 100).toFixed(0)}%`);
  }
  for (const n of [3, 6, 10]) {
    const { town } = quiet();
    const ranks = Array.from({ length: n }, () => MonsterRank.Grunt);
    const group = ring(town, ranks);
    let t = 0;
    for (; t < 300 && sagaState(town) !== Saga.Fallen && group.some((m) => m.health > 0); t += 1 / 60) town.advance(1 / 60);
    console.log(`${n} grunts round Odin: ${sagaState(town) === Saga.Fallen ? 'Odin fell' : 'all felled'} after ${t.toFixed(1)}s, Odin at ${(odinOf(town)!.health * 100).toFixed(0)}%, ${group.filter((m) => m.health <= 0).length} felled`);
  }
  {
    const { town, odin } = quiet();
    odin.health = 0.5;
    for (let t = 0; t < 60; t += 1 / 60) town.advance(1 / 60);
    console.log(`standing: from 50% to ${(odin.health * 100).toFixed(1)}% in 60s; full from empty in ${(1 / 0.0018 / 60).toFixed(1)} min`);
    console.log(`by a campfire: ${campfireRules.healthPerSecond * 100}% a second, full from empty in ${(1 / campfireRules.healthPerSecond).toFixed(0)}s`);
  }
  resetInvasionDials();
});
