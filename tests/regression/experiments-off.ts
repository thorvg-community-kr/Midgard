// The regression suite pins the game's own rules: every experiment (`experiments.ts`) is off here, and a test of an
// experiment switches it on itself.
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';

setExperiments(Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])));
