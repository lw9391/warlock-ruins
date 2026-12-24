import { defineConfig } from '@playwright/test';

const PORT = 4173;

/** Tests the built game, served from the same path as on GitHub Pages. Build it first. */
export default defineConfig({
  testDir: 'tests/browser',
  // The test browser draws in software and uses every core it gets.
  workers: 2,
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}/warlock-ruins/`,
    viewport: { width: 640, height: 360 },
  },
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/warlock-ruins/`,
  },
});
