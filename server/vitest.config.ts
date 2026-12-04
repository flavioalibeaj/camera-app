import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The tests use the GLOBAL describe/it/expect that the running Vitest
    // provides, instead of `import … from 'vitest'`.
    //
    // Why: this repo has two copies of vitest (the Angular client's at the
    // root, the server's here). Node looks for packages by walking UP the
    // folders, so a test's `import 'vitest'` can end up at the root copy. Its
    // runner was never started, and every suite then fails with "Vitest failed
    // to find the runner" (seen now and then, never reliably reproduced).
    // Globals always come from the Vitest that is actually running.
    globals: true,
  },
});
