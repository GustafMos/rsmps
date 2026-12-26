/// <reference types="vitest/config" />
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { phoneLink } from './vite-plugins/phone-link';
import { crowdRelay } from './vite-plugins/crowd-relay';
import { ortFiles } from './vite-plugins/ort-files';
import { mediapipeFiles } from './vite-plugins/mediapipe-files';
import { playManifest } from './vite-plugins/play-manifest';
import { liveRuntime } from './vite-plugins/live-runtime';

/**
 * RSMPS_LAN=1 (npm run dev:lan): enable the phone link (scan a QR code to use a phone as a camera). The app itself stays on
 * http://localhost, as in plain `npm run dev`, so both modes show the same projects (a browser stores them per address); phones
 * get an https address of their own on the next port (see vite-plugins/phone-link.ts).
 */
const lan = process.env.RSMPS_LAN === '1';
/** Test hook only (never needed in use): RSMPS_LAN_NOSSL=1 serves the LAN mode over plain http so a headless browser can reach it. */
const ssl = lan && process.env.RSMPS_LAN_NOSSL !== '1';
/** A real certificate (for example from `tailscale cert`): RSMPS_CERT / RSMPS_KEY are paths to PEM files. Replaces the self-signed one. */
const realCert = lan && process.env.RSMPS_CERT && process.env.RSMPS_KEY ? { cert: readFileSync(process.env.RSMPS_CERT), key: readFileSync(process.env.RSMPS_KEY) } : null;

/** Stamps every build into dist/sw.js so each release is a new service worker (it then replaces the old one and its saved files). */
function stampServiceWorker(): PluginOption {
  let outDir = 'dist';
  return {
    name: 'rsmps-stamp-sw',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      const file = resolve(outDir, 'sw.js');
      if (!existsSync(file)) return;
      const version = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')).version as string;
      writeFileSync(file, readFileSync(file, 'utf8').replace('__BUILD__', `${version}-${Date.now().toString(36)}`));
    },
  };
}

export default defineConfig(() => {
  const plugins: PluginOption[] = [react(), phoneLink({ lan, https: ssl, tls: realCert, tailnetName: realCert ? process.env.RSMPS_TS_NAME : undefined }), crowdRelay(), ortFiles(__dirname), mediapipeFiles(__dirname), stampServiceWorker(), playManifest(), liveRuntime(__dirname)];
  return {
    base: './',
    plugins,
    // manifold-3d (recipe booleans) finds its .wasm beside its own file; pre-bundling would move the file away from it
    optimizeDeps: { exclude: ['manifold-3d'] },
    // CPU-heavy tests (scan, zip, GPU readback) run side by side; the 5 s default is too tight on a busy machine.
    // .claude holds temporary working copies of the project: their tests are not this tree's tests
    // src/golden is the golden-projects check: it has its own CI job and `npm run golden` (scripts/golden.mjs sets GOLDEN_RUN), so the normal run skips it.
    // CI draws through software Vulkan on a shared runner: same tests, more time
    test: { setupFiles: process.env.CORE_OFF === '1' ? ['./src/wasm/core-off.setup.ts'] : [], testTimeout: process.env.CI ? 120_000 : 30_000, hookTimeout: process.env.CI ? 120_000 : 30_000, exclude: ['**/node_modules/**', '**/dist/**', '.claude/**', ...(process.env.GOLDEN_RUN === '1' ? [] : ['src/golden/**'])] },
    worker: {
      format: 'es' as const,
    },
    build: {
      target: 'es2022',
      sourcemap: true,
      rollupOptions: {
        input: { main: resolve(__dirname, 'index.html'), phone: resolve(__dirname, 'phone.html'), play: resolve(__dirname, 'play.html'), draw: resolve(__dirname, 'draw.html'), wallpaper: resolve(__dirname, 'wallpaper.html') },
      },
    },
    server: {
      port: 5173,
      open: false,
      // Build outputs must not be watched: a locked file in release/ (the packaged app) crashed the dev server.
      watch: { ignored: ['**/release/**', '**/.desktop-stage/**', '**/dist/**', '**/dist-cli/**', '**/tmp/**', '**/test-output*/**'] },
      // LAN mode: reachable by IP and by host names such as machine.tailnet.ts.net (Vite's host check would otherwise refuse names).
      // Requests arrive through the https front with the phone's host name, so Vite's host check is off in LAN mode. Only the plain-http
      // test mode opens the dev server itself to the network.
      ...(lan ? { allowedHosts: true as const, ...(ssl ? {} : { host: true }) } : {}),
    },
  };
});
