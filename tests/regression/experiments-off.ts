// The regression suite pins the game's own rules: every experiment switch (`experiments.ts`) is off here, and a test of
// an experiment switches it on itself. The days of battle are no switch: they are the game (`battle-state.ts`), and a
// town plays by them once its days have begun.
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';

setExperiments(Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])));
