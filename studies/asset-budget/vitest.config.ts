import { defineConfig } from 'vitest/config';

// Studies of the asset budget that run in Node: `npx vitest run --config studies/asset-budget/vitest.config.ts`.
export default defineConfig({
  test: { include: ['studies/asset-budget/**/*.study.ts'], testTimeout: 600000 },
});
