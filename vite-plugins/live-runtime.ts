/**
 * Writes `live-runtime/` next to the built app: the program pieces an exported live page is made of. One core and one small piece
 * per node file, split by esbuild so shared code is there once, and `manifest.json` saying which piece holds which node type and
 * what each piece imports. "Export website" copies only the pieces the page's nodes need (src/io/site/live-export-app.ts).
 */
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PluginOption } from 'vite';
import type { Plugin } from 'esbuild';

export interface LiveManifest {
  core: string;
  /** Node type id to the piece that registers it. */
  types: Record<string, string>;
  /** Piece to the pieces it imports. */
  imports: Record<string, string[]>;
}

const walk = (dir: string): string[] =>
  readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const p = join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : name.endsWith('.node.ts') ? [p] : [];
    });

/** Vite-only imports (`?url`, `?worker`, `?raw`): a live page runs none of what they load. */
const viteOnly: Plugin = {
  name: 'vite-only',
  setup(b) {
    b.onResolve({ filter: /\?(url|worker|raw|worker&inline|inline)$/ }, (a) => ({ path: a.path, namespace: 'vite-only' }));
    b.onLoad({ filter: /.*/, namespace: 'vite-only' }, () => ({ contents: 'export default "";', loader: 'js' }));
  },
};

export async function buildLiveRuntime(root: string, outDir: string): Promise<LiveManifest> {
  const { build } = await import('esbuild');
  const { globPlugin } = (await import(pathToFileURL(join(root, 'scripts/build-cli.mjs')).href)) as { globPlugin: Plugin };
  const { liveSlim } = (await import(pathToFileURL(join(root, 'scripts/live-slim.mjs')).href)) as { liveSlim: Plugin };
  const nodes = walk(join(root, 'src/engine/nodes'));
  const work = mkdtempSync(join(tmpdir(), 'live-runtime-'));
  try {
    // which types each node file registers: run the registry once, in Node
    const ids = [
      `import ${JSON.stringify(join(root, 'src/live/gpu-constants'))};`,
      ...nodes.map((f, i) => `import * as n${i} from ${JSON.stringify(f)};`),
      `import { Registry } from ${JSON.stringify(join(root, 'src/engine/define'))};`,
      `export const types = [${nodes.map((_, i) => `n${i}`).join(', ')}].map((m) => new Registry().registerModule(m));`,
    ];
    const listing = join(work, 'ids.mjs');
    await build({ bundle: true, logLevel: 'silent', plugins: [globPlugin, viteOnly], stdin: { contents: ids.join('\n'), resolveDir: root, loader: 'ts' }, platform: 'node', format: 'esm', outfile: listing, external: ['sharp', 'webgpu', 'onnxruntime-node', '@ffmpeg-installer/ffmpeg'], define: { 'import.meta.env': 'undefined' }, banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
    const { types } = (await import(pathToFileURL(listing).href)) as { types: string[][] };

    const made = await build({
      entryPoints: [join(root, 'src/live/export-entry.ts'), ...nodes],
      bundle: true,
      splitting: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      minify: true,
      legalComments: 'none',
      logLevel: 'error',
      metafile: true,
      plugins: [liveSlim, globPlugin, viteOnly],
      outdir: outDir,
      outbase: join(root, 'src'),
      entryNames: 'n/[name]-[hash]',
      chunkNames: 'c/[hash]',
      define: { 'import.meta.env': 'undefined', 'process.env.NODE_ENV': '"production"' },
      loader: { '.wasm': 'file', '.ttf': 'file', '.woff2': 'file', '.png': 'file' },
      external: ['node:*', 'module', 'fs', 'path', 'url', 'worker_threads', 'child_process', 'crypto'],
    });
    const out = (p: string) => relative(outDir, resolve(p)).replace(/\\/g, '/');
    const manifest: LiveManifest = { core: '', types: {}, imports: {} };
    for (const [path, o] of Object.entries(made.metafile.outputs)) {
      const file = out(path);
      manifest.imports[file] = o.imports.filter((i) => !i.external).map((i) => out(i.path));
      if (!o.entryPoint) continue;
      const source = resolve(o.entryPoint);
      if (source === join(root, 'src/live/export-entry.ts')) manifest.core = file;
      else for (const id of types[nodes.indexOf(source)] ?? []) manifest.types[id] = file;
    }
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest));
    return manifest;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function liveRuntime(root: string): PluginOption {
  let outDir = join(root, 'dist');
  return {
    name: 'rsmps-live-runtime',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    async closeBundle() {
      await buildLiveRuntime(root, join(outDir, 'live-runtime'));
    },
  };
}
