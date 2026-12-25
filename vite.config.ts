import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serves the game from this path. `npm run preview` uses it too.
  base: '/warlock-ruins/',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: {
    target: 'es2023',
    // Rapier carries its WebAssembly as text, 4.3 MB of it, and Three.js is large too.
    chunkSizeWarningLimit: 5500,
  },
  test: {
    include: ['**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    // Some tests play hundreds of thousands of ticks, which takes long on a busy machine.
    testTimeout: 60_000,
  },
});
