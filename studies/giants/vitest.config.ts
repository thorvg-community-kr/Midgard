import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['studies/giants/*.test.ts'], testTimeout: 900000, maxWorkers: 2 } });
