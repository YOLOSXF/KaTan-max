import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const backend = 'http://127.0.0.1:' + (process.env.PORT || '8787')

export default defineConfig({
  plugins: [vue()],
  publicDir: 'public',
  build: { outDir: 'dist/client' },
  server: {
    proxy: {
      '/api': backend,
      '/ws': { target: backend, ws: true },
    },
  },
})
