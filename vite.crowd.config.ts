import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/** Builds only the Crowd Cameras phone page (crowd.html) into dist-crowd/, which the relay (crowd-relay/) serves at /j/<room>. */
export default defineConfig({
  base: '/',
  publicDir: false,
  build: {
    target: 'es2022',
    outDir: 'dist-crowd',
    emptyOutDir: true,
    rollupOptions: { input: { crowd: resolve(__dirname, 'crowd.html') } },
  },
});
