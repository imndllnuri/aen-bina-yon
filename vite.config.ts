import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves the demo at https://imndllnuri.github.io/aen-bina-yon/ (the default).
  // A copy on its own domain builds with VITE_BASE_PATH=/ . An empty value means "not set".
  base: process.env.VITE_BASE_PATH || '/aen-bina-yon/',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Playwright tests (e2e/) run separately. The Edge Function logic is plain TypeScript and is tested here.
    include: ['src/**/*.test.{ts,tsx}', 'supabase/functions/**/*.test.ts'],
    css: false,
  },
})
