import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['studies/dungeons/*.test.ts'], testTimeout: 120000 } });
