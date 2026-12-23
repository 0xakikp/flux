import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

// Built into dist/ and bundled inside the Tauri desktop app (desktop/src-tauri).
export default defineConfig({
  plugins: [react()],
  define: { __FLUX_VERSION__: JSON.stringify(version) },
  base: './',
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
