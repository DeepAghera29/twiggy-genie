import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // Vite 5 does not know `node:sqlite` is a builtin; see src/test/sqlite-shim.ts.
      'node:sqlite': path.join(rootDir, 'src', 'test', 'sqlite-shim.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 20000,
    env: {
      DB_PATH: ':memory:',
      AUTH_SECRET: 'test-secret-do-not-use-in-prod',
      STREAM_DELAY_MS: '0',
      ORDER_STAGE_MS: '60000',
      WEATHER_ENABLED: 'false',
    },
  },
});
