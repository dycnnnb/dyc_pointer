import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(__dirname),
  test: {
    include: ['electron/**/__tests__/**/*.test.ts'],
    alias: {
      '@shared': resolve(__dirname, 'electron'),
    },
  },
});
