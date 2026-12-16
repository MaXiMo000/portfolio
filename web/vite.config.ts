import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // worlds.html is the Worlds Within redesign, built alongside the current site until it replaces it.
    rolldownOptions: { input: { main: 'index.html', worlds: 'worlds.html' } },
  },
})
