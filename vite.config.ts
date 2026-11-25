import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  // Relative asset paths, so the build also works when the desktop app loads it from a file.
  base: './',
  plugins: [vue()],
})
