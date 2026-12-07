import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  // Relative asset paths, so the build also works when the desktop app loads it from a file.
  base: './',
  plugins: [vue()],
  // Build information shown in the app and used to detect a newer release (src/updates.ts).
  // The release workflow sets SQUADRON_VIBE_TAG (v-<n>) and SQUADRON_VIBE_REPO (owner/name);
  // local builds have no tag and check for releases only when SQUADRON_VIBE_REPO is set.
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __BUILD_TAG__: JSON.stringify(process.env.SQUADRON_VIBE_TAG ?? ''),
    __RELEASE_REPO__: JSON.stringify(process.env.SQUADRON_VIBE_REPO ?? ''),
  },
})
