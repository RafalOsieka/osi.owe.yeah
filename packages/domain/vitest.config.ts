import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    name: 'domain',
    include: ['test/**/*.{test,spec}.ts'],
    environment: 'node',
    // The domain is pure (no I/O, no globals, no module state), so test files share workers
    // instead of each starting its own: half the run time. A test that needs a fresh module
    // graph doesn't belong in this package.
    isolate: false,
  },
});
