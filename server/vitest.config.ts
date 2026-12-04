import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Vitest 5 caches transformed modules on disk by default. This repo has two
    // copies of vitest (the Angular client's at the root, the server's here),
    // and that cache now and then served the server tests a stale entry: every
    // suite then failed with "Vitest failed to find the runner". This suite
    // runs in about a second, so the cache isn't worth it.
    fsModuleCache: false,
  },
});
