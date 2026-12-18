import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // The backend is a separate Node project tested via `node --test`
    // (see backend/package.json); it must never be picked up here.
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    environment: 'jsdom',
    environmentOptions: {
      jsdom: {
        url: 'http://localhost:5199/',
      },
    },
    globals: true,
    setupFiles: ['./src/testing/setupTests.ts'],
  },
})
