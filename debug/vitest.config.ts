// Without this file, Vitest would use the config of the repository root, which only runs the tests of src/.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['workflows*/**/*.test.ts'],
    environment: 'node',
  },
});
