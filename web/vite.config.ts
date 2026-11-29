import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5177,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8004',
        changeOrigin: true,
      },
      '/sitemap.xml': {
        target: 'http://127.0.0.1:8004',
        changeOrigin: true,
      },
      '/llms.txt': {
        target: 'http://127.0.0.1:8004',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8004',
        ws: true,
      },
    },
  },
})
