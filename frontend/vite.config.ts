import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5199,
    strictPort: true,
    proxy: {
      // Forwards to the local backend (Phase 9.1). This is a development
      // convenience only — production deployment must provide equivalent
      // same-origin routing (e.g. a reverse proxy or platform rewrite
      // rule), not this dev-server proxy.
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/oauthCallback': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
