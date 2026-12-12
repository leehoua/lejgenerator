import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the React app runs on Vite (port 5173) and API calls go to the
// Express/SQLite server on port 3001.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH || '/react-vite-deploy',
  server: {
    proxy: { '/api': 'http://localhost:3001' },
  },
})
