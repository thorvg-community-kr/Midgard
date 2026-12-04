// Wood and stone a worker gathers a minute, by tier and "Busy workers" cards: workers made beside Odin at peace.
// `node studies/worker-split/run.mjs rates.ts [seed ...] [--minutes=N]`
import { Product } from '../../packages/engine/src/building-catalog';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { refreshPerks } from '../../packages/engine/src/odin-perks';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';

const args = process.argv.slice(2),
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(args.find((a) => a.startsWith('--minutes='))?.split('=')[1] ?? 3),
  count = 4, dt = 0.1;
const cases: [string, number, number][] = [['tier 1, no cards', 1, 0], ['tier 1, 10 Busy workers', 1, 10], ['tier 2', 2, 0], ['tier 3', 3, 0], ['tier 3, 10 Busy workers', 3, 10]];
for (const [name, tier, cards] of cases) {
  let total = 0;
  for (const seed of seeds.length ? seeds : [5, 11]) {
    const town = newOdinTown(seed);
    town.peace = true;
    for (let i = 0; i < cards; ++i) town.told.push('perk:units:work');
    const at = odinOf(town)!.position;
    for (let i = 0; i < count; ++i) {
      const p = makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable({ x: at.x + i - 1.5, y: at.y + 1 }), 'worker');
      if (p) p.level = tier;
    }
    refreshPerks(town);
    let seen = town.behaviour.nextPoolMove;
    for (let t = 0; t < (minutes * 60) / dt; ++t) {
      town.advance(dt);
      for (const move of town.behaviour.poolMoves)
        if (move.serial >= seen && move.kind === 'into' && (move.product === Product.Wood || move.product === Product.Stone)) total += move.count;
      seen = town.behaviour.nextPoolMove;
    }
  }
  const runs = seeds.length || 2;
  console.log(`${name}: ${(total / runs / count / minutes).toFixed(2)} wood+stone a worker-minute`);
}
