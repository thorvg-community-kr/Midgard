import { defineConfig } from 'vitest/config';

// `npx vitest run --config studies/perf/vitest.determinism.config.ts`: the engine of the snapshot taken before a change
// and of this tree, tick for tick (studies/perf/determinism.ts). Not part of the suite.
export default defineConfig({ test: { include: ['studies/perf/determinism.test.ts'], testTimeout: 600000 } });
