import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(
      process.env.CF_PERSIST_PATH
        ? { persistState: { path: process.env.CF_PERSIST_PATH } }
        : undefined,
    ),
  ],
  base: '/',
})
