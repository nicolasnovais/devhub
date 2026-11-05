import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    // Git tests spawn dozens of real git processes, and parallel workers push them past the 5 s default.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
