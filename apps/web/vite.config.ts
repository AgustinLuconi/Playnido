import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { configDefaults } from 'vitest/config'
import { defineConfig } from 'vite'
import { BRAND } from './src/brand.ts'

const proxy = { '/api': process.env.API_URL ?? 'http://localhost:8000' }

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    { name: 'brand', transformIndexHtml: (html) => html.replaceAll('%BRAND%', BRAND) },
  ],
  // hls.js pesa eso y se baja solo al abrir el primer video.
  build: { chunkSizeWarningLimit: 650 },
  server: { proxy },
  preview: { proxy },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts',
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
