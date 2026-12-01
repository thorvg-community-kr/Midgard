// The World Tree within Ymir's brow and on the old strand: how far its branch leans away from land (`branchPlan`'s
// lift, 1 upright) and how many of its leaf masses had to be left out, on seeds 5, 11 and 42 (and 23 on the strand).
import { it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { WorldMap } from '../../packages/engine/src/world-map';
import { branchPlan } from '../../packages/native-renderer/src/world-tree';
it('plan', () => {
  setExperiments({ arena: true });
  const left = (raised: number) => raised.toString(2).split('1').length - 1;
  for (const seed of [5, 11, 42]) {
    const plan = branchPlan(newOdinTown(seed).world);
    process.stderr.write(`brow seed ${seed} lift ${plan.lift}${plan.upright ? " upright" : ""} sprays turned left out ${left(plan.raised)}\n`);
  }
  for (const seed of [5, 11, 23, 42]) {
    const plan = branchPlan(WorldMap.generate(seed, 176, 176, true));
    process.stderr.write(`strand seed ${seed} lift ${plan.lift}${plan.upright ? " upright" : ""} sprays turned left out ${left(plan.raised)}\n`);
  }
});
