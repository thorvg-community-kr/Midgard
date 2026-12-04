// A worker shot at by a raider's archer in a day's battle, with and without Workers fight back: where it goes, whether
// it strikes the shooter, and what it does after. `node studies/worker-split/run.mjs shot-worker.ts [seed ...]`
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { distance } from '../../packages/engine/src/geometry';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { startAtDay } from '../../packages/engine/src/day-start';
import { roundOutlook } from '../../packages/engine/src/raid-rounds';
import { sendRanks } from '../../packages/engine/src/town-monsters';
import { unitTypeOf } from '../../packages/engine/src/unit-types';
import { strikerOf } from '../../packages/engine/src/worker-strikes';

const seeds = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number), dt = 1 / 60;
for (const seed of seeds.length ? seeds : [5]) {
  for (const card of [false, true]) {
    const town = newOdinTown(seed);
    startAtDay(town, 2);
    if (card) town.told.push('perk:units:workers-fight');
    for (let i = 0; i < 60 * 200 && roundOutlook(town)?.phase !== 'round'; ++i) town.advance(dt);
    const odin = odinOf(town)!, worker = town.folk.find((p) => p !== odin && p.health > 0 && unitTypeOf(p) === 'worker')!;
    // Only Odin, far off, and this worker; one archer of the horde 3.9 tiles from it, the rest of the horde gone.
    town.folk.splice(0, town.folk.length, odin, worker);
    odin.position = town.grid.nearestWalkable({ x: worker.position.x + 12, y: worker.position.y + 12 });
    town.beasts.length = 0;
    const [shooter] = sendRanks(town, 0, [MonsterRank.Spitter]);
    shooter.position = town.grid.nearestWalkable({ x: worker.position.x + 2.75, y: worker.position.y - 2.75 });
    shooter.path = [];
    const start = { ...worker.position }, rows: string[] = [];
    let struckIt = 0, dead = -1, last = shooter.health;
    for (let i = 0; i < 60 * 25; ++i) {
      town.beasts.splice(0, town.beasts.length, ...town.beasts.filter((m) => m === shooter));
      worker.health = Math.max(worker.health, 0.5);
      odin.health = 1;
      town.advance(dt);
      if (shooter.health < last) ++struckIt;
      last = shooter.health;
      if (shooter.health <= 0 && dead < 0) dead = town.time;
      if (i % 60 === 0)
        rows.push(`${(i / 60).toFixed(0)}s gap ${distance(worker.position, shooter.position).toFixed(1)} from start ${distance(worker.position, start).toFixed(1)} act ${worker.activity} foe ${worker.foe} striker ${strikerOf(town, worker)} shooter ${shooter.health > 0 ? shooter.health.toFixed(2) : 'dead'}`);
    }
    console.log(`seed ${seed} card ${card}: blows landed on the shooter ${struckIt}, shooter dead at ${dead < 0 ? 'never' : dead.toFixed(1)}`);
    console.log(rows.join('\n'));
  }
}
