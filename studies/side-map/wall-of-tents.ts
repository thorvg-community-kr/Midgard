// Map 3: a row of built tents staked across the whole band behind the pass, on the day-2 dawn of the day jump; does
// the horde still reach the start? `node studies/side-map/run.mjs wall-of-tents <seeds...>`
import { setExperiments, experimentDefaults } from '../../packages/engine/src/experiments';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { startAtDay } from '../../packages/engine/src/day-start';
import { browOf, browPoint, longRulesOf } from '../../packages/engine/src/brow-shape';
import { Structure } from '../../packages/engine/src/building-catalog';
import { distance } from '../../packages/engine/src/geometry';
import { rebuildGround } from '../../packages/engine/src/play-area';
import { walkingObstacles } from '../../packages/engine/src/town-models';

// `--map=4` measures Map 4, the stage; Map 3 otherwise.
const stage = process.argv.includes('--map=4');
setExperiments({ ...experimentDefaults(), longMap: !stage, stageMap: stage });
for (const seed of process.argv.slice(2).filter((a) => !a.startsWith('--')).map(Number)) {
  const town = newOdinTown(seed), brow = browOf(town.world)!;
  startAtDay(town, 2);
  let tents = 0;
  const l = longRulesOf(brow);
  for (let v = l.top - 3; v <= l.bottom + 3; v += 1) {
    const { spot, check } = town.buildingSite(Structure.Tent, browPoint(brow, l.left * 30 / 51, v), 0);
    if (!check.ok || !town.place(Structure.Tent, spot.center, spot.angle)) continue;
    const b = town.placed.at(-1)!;
    b.progress = 1;
    b.health = 1;
    ++tents;
  }
  rebuildGround(town, walkingObstacles(town.placed));
  const camp = town.world.camp();
  let first = -1, seen = -1, nearest = Infinity, torn = 0;
  for (let k = 0; k < 3600 && (first < 0 || k / 10 < first + 30); ++k) {
    odinOf(town)!.health = 1;
    town.advance(0.1);
    for (const m of town.beasts) if (m.raider && m.health > 0) {
      if (seen < 0) seen = k / 10;
      const d = distance(m.position, camp);
      nearest = Math.min(nearest, d);
      if (d < 6 && first < 0) first = k / 10;
    }
  }
  for (const b of town.placed) if (b.kind === Structure.Tent && b.health < 1) ++torn;
  console.log(`seed ${seed}: ${tents} tents across the band; first raider out at ${seen} s and within 6 tiles of the start at ${first} s, nearest ${nearest.toFixed(1)} tiles; ${torn} tents damaged; raiders afield ${town.beasts.filter((m) => m.raider && m.health > 0).length}`);
}
