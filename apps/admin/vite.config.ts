/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Bundled from source (#1035): the package is linked into node_modules
      // as CommonJS `dist`, which Vite would not pre-bundle (linked packages
      // count as source). Same path as `paths` in tsconfig.json.
      '@ffd-connect/shared': fileURLToPath(
        new URL('../../packages/shared/src/index.ts', import.meta.url),
      ),
    },
  },
  build: { sourcemap: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    css: false,
    // Every page test renders Mantine in jsdom and replays user input: pure
    // CPU, up to ~1.5 s per test when the file runs alone. Vitest's default
    // (one worker per logical core but one) plus anything else running on the
    // machine (backend/client suites, other worktree sessions) slowed those
    // tests 5-20x, past the 5 s default budget: tests failed in the full suite
    // and passed alone (#546). Half the cores, as the backend Jest config,
    // cut the timeouts and the wall time of the suite on a 6-core machine;
    // the budget matches the client's (jest.polyfills.js). Measured on #546.
    maxWorkers: '50%',
    testTimeout: 15_000,
    // Node >= 25 ships a native, flag-gated localStorage global that shadows
    // jsdom's (it is undefined without --localstorage-file). Turn it off so
    // tests always see jsdom's Web Storage, on Node 22 (CI) and newer alike.
    execArgv: ['--no-experimental-webstorage'],
  },
});
