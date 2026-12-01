import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['studies/arena/*.test.ts'], testTimeout: 900000, maxWorkers: 2 } });
