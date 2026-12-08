import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

/**
 * A machine-readable test report, but only when asked for.
 *
 * `CI_JUNIT=path npm test` writes JUnit XML there. This exists because a red job's *test output* was not readable
 * from the run — `gh run view --log` returned nothing for the failing job — so diagnosing a single failure meant
 * running all 2,870 tests on the machine that was supposed to be free, which is exactly the load the workflow exists
 * to absorb. With the XML uploaded as an artifact, the failing assertion is a download away.
 *
 * Off by default: a local `npm test` writes no file it did not ask for, and the reporter list is unchanged.
 */
const junitPath = process.env.CI_JUNIT;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    ...(junitPath
      ? {
          reporters: ['default', 'junit'],
          outputFile: { junit: junitPath },
        }
      : {}),
    /**
     * Absolute on purpose.
     *
     * A relative `'./src/test/setup.ts'` is resolved by Vitest against its own notion of the
     * project root, which is *not* necessarily this config's directory when the suite is started
     * from a directory nested inside another checkout (unpacking the slow-track source package
     * inside an existing clone does exactly that). A v2.0.18 run on another machine then failed to
     * load this file at all — `Failed to load url …/src/test/setup.ts`, 120 test files, zero
     * assertions executed. `__dirname` pins it to the file that declares it, so the suite means the
     * same thing wherever it is started from.
     */
    setupFiles: [path.resolve(__dirname, './src/test/setup.ts')],
    // Git worktrees for parallel workstreams live under .worktrees/ INSIDE the repo
    // root (needed for the file sandbox). Without this, `vitest run` would also
    // collect every worktree's copy of the suite and report thousands of tests.
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', '.worktrees/**', 'release/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**'],
      exclude: [
        'node_modules/',
        'dist/**',
        'scripts/**',
        'src/test/**',
        '**/*.d.ts',
      ],
      // Real gate, not a formality: thresholds sit a few points below the measured
      // baseline so normal churn passes but a genuine regression turns CI red.
      // Measured on main after the compaction cut (CI run 48080930019, 740 files):
      // lines 75.93%, statements 75.93%, branches 80%, functions 76.68%.
      thresholds: {
        lines: 73,
        statements: 73,
        branches: 60,
        functions: 58,
      },
    },
  },
});
