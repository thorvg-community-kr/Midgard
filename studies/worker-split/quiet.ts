// Wood against stone with nothing to build: twelve workers made beside Odin in a new game at peace gather of
// themselves for some minutes, and what reaches the stores is counted (`workerVarietyOf`: woodcutters and miners).
// `node studies/worker-split/run.mjs quiet.ts [seed ...] [--minutes=N] [--workers=N]`
import { Product } from '../../packages/engine/src/building-catalog';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';

const args = process.argv.slice(2),
  seeds = args.filter((a) => /^\d+$/.test(a)).map(Number),
  minutes = Number(args.find((a) => a.startsWith('--minutes='))?.split('=')[1] ?? 4),
  count = Number(args.find((a) => a.startsWith('--workers='))?.split('=')[1] ?? 12),
  dt = 0.1;
for (const seed of seeds.length ? seeds : [5, 11]) {
  const town = newOdinTown(seed);
  town.peace = true;
  const at = odinOf(town)!.position;
  for (let i = 0; i < count; ++i) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable({ x: at.x + (i % 4) - 1.5, y: at.y + Math.floor(i / 4) + 1 }), 'worker');
  let seen = town.behaviour.nextPoolMove, wood = 0, stone = 0;
  for (let t = 0; t < (minutes * 60) / dt; ++t) {
    town.advance(dt);
    for (const move of town.behaviour.poolMoves)
      if (move.serial >= seen && move.kind === 'into') {
        if (move.product === Product.Wood) wood += move.count;
        else if (move.product === Product.Stone) stone += move.count;
      }
    seen = town.behaviour.nextPoolMove;
  }
  console.log(`seed ${seed}, ${count} workers, ${minutes} min at peace: wood ${wood}, stone ${stone}`);
}
