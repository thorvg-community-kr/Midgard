// A census of the play area on seeds 5, 11 and 42, Ymir's brow on (`ARENA=0` for the present shore, `LEFT=hills` for
// the left range with hills in front): ground, trees
// (in play, and within eight tiles of the start), tiles with trees, quarries, and the one way.
// Run: npx vitest run --config studies/arena/vitest.config.ts studies/arena/census.test.ts
import { it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { deposit } from '../../packages/engine/src/mining';
import { browRules } from '../../packages/engine/src/brow-shape';

it('census', () => {
  setExperiments({ arena: process.env.ARENA !== '0' });
  // `LEFT=hills` for the left range with a lower line of hills in front of it.
  browRules.left.range = process.env.LEFT === 'hills' ? 'hills' : 'range';
  for (const seed of [5, 11, 42]) {
    const t = newOdinTown(seed), a = playArea(t.world), W = t.world.width(), c = t.world.camp();
    let trees = 0, near = 0, stands = 0, rocks = 0;
    for (let cell = 0; cell < a.inside.length; ++cell) {
      if (!a.inside[cell]) continue;
      const x = cell % W, y = Math.floor(cell / W), n = t.world.tiles[cell].trees;
      trees += n;
      if (n) ++stands;
      if (n && Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) < 8) near += n;
      if (deposit(t.world, x, y)) ++rocks;
    }
    process.stderr.write(`seed ${seed} land ${a.land} trees ${trees} on ${stands} tiles, ${near} within 8 of the start, rocks ${rocks}\n`);
  }
});
