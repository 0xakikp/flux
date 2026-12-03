import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Built into dist/ and bundled inside the Tauri desktop app (desktop/src-tauri).
export default defineConfig({
  plugins: [react()],
  base: './',
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
