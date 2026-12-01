// The World Tree within Ymir's brow: how high its branch climbs (`branchPlan`'s lift, 1 the full climb) and how many of
// its sprays had to turn away from land, on seeds 5, 11 and 42.
import { it } from 'vitest';
import { setExperiments } from '../../packages/engine/src/experiments';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { branchPlan } from '../../packages/native-renderer/src/world-tree';
it('plan', () => {
  setExperiments({ arena: true });
  for (const seed of [5, 11, 42]) {
    const plan = branchPlan(newOdinTown(seed).world);
    process.stderr.write(`seed ${seed} lift ${plan.lift} raised ${plan.raised.toString(2).split('1').length - 1}\n`);
  }
});
