import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src/renderer/src'),
      '@shared': resolve(__dirname, 'src/shared')
    }
  },
  test: {
    environment: 'jsdom',
    globals: false,
    include: [
      'src/shared/**/*.test.ts',
      'src/renderer/src/**/*.test.ts',
      'src/renderer/src/**/*.test.tsx'
    ],
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      include: ['src/renderer/src/lib/**/*.ts', 'src/shared/**/*.ts'],
      reportsDirectory: 'coverage'
    }
  }
});
