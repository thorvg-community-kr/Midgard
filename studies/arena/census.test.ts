// Run: npx vitest run --config studies/arena/vitest.config.ts studies/arena/census.test.ts
// A census of the arena on seeds 5, 11 and 42: ground, trees, rocks (quarries) and the way in.
import { it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { playArea } from '../../packages/engine/src/play-area';
import { deposit } from '../../packages/engine/src/mining';

it('census', () => {
  for (const arena of [true, false]) {
    setExperiments({ arena });
    for (const seed of [5, 11, 42]) {
      const t = newOdinTown(seed), a = playArea(t.world), W = t.world.width();
      let trees = 0, rocks = 0, fieldRocks = 0;
      for (let c = 0; c < a.inside.length; ++c) {
        if (!a.inside[c]) continue;
        trees += t.world.tiles[c].trees;
        if (deposit(t.world, c % W, Math.floor(c / W))) { ++rocks; if (a.field[c]) ++fieldRocks; }
      }
      const e = a.entries[a.way];
      process.stderr.write([arena ? 'arena' : 'present', seed, 'land', a.land, 'trees', trees, 'rocks', rocks, 'on field', fieldRocks, 'entries', a.entries.length, 'gate→mouth', e && Math.hypot(e.gate.x - e.mouth.x, e.gate.y - e.mouth.y).toFixed(1)].join(' ') + '\n');
    }
  }
});
