import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['studies/defence/*.test.ts'], testTimeout: 600000, maxWorkers: 2 } });
