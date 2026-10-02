import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'

// Backend port follows the same PORT env the server reads (default 3000).
const backend = `http://localhost:${process.env.PORT || 3000}`

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // Absolute base: the UI calls /api and /v1 absolutely, and the backend
  // serves this build from the site root in production.
  base: '/',
  // The inspector plugin is a dev aid — keep it out of production builds.
  plugins: [command === 'serve' && inspectAttr(), react()].filter(Boolean),
  server: {
    port: 7100,
    strictPort: true, // fail loudly instead of drifting to 7101 while scripts print 7100
    proxy: {
      // NexusHub v2 backend (engine, gateway, advisor)
      '/api': { target: backend, changeOrigin: true },
      '/v1': { target: backend, changeOrigin: true },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
