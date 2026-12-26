import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 900, rollupOptions: { input: ['index.html', 'companion.html'] } },
  server: { proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
})
