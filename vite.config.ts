import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serves the game from this path. `npm run preview` uses it too.
  base: '/warlock-ruins/',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: {
    target: 'es2023',
    // Three.js alone is larger than Vite's default warning.
    chunkSizeWarningLimit: 900,
  },
  test: { include: ['**/*.test.ts'], exclude: ['node_modules', 'dist'] },
});
