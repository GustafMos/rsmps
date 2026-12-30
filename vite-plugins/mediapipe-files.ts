import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Ships the WebAssembly of `@mediapipe/tasks-vision` (Apache-2.0) that the Body Pose, Face Capture and Hand Tracking nodes load LAZILY (one copy, shared), under `mediapipe/` next to the app:
 *   vision_wasm_internal.js    its loader (~330 KB)
 *   vision_wasm_internal.wasm  the runtime (~15 MB)
 * Plain copies, not bundled: nothing fetches them until one of those nodes runs (src/io/body-pose.ts, src/io/face-capture.ts), so startup and everyone who never uses
 * the node pay only the download size of the site. The same URLs are served by the dev server.
 */
export const MEDIAPIPE_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'] as const;

const MIME: Record<string, string> = { '.js': 'text/javascript', '.wasm': 'application/wasm' };

export function mediapipeFiles(root = process.cwd()): Plugin {
  const dist = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
  const check = () => {
    const missing = MEDIAPIPE_FILES.filter((f) => !existsSync(join(dist, f)));
    if (missing.length) throw new Error(`mediapipe-files: ${missing.join(', ')} not found in node_modules/@mediapipe/tasks-vision/wasm (run npm install)`);
  };
  return {
    name: 'rsmps-mediapipe-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = /^\/mediapipe\/([\w.-]+)(?:\?.*)?$/.exec(req.url ?? '')?.[1];
        if (!name || !(MEDIAPIPE_FILES as readonly string[]).includes(name)) return next();
        const file = join(dist, name);
        if (!existsSync(file)) return next();
        res.setHeader('Content-Type', MIME[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream');
        res.setHeader('Content-Length', String(statSync(file).size));
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      check();
      for (const f of MEDIAPIPE_FILES) this.emitFile({ type: 'asset', fileName: `mediapipe/${f}`, source: readFileSync(join(dist, f)) });
    },
  };
}
