// Bundles the desktop main process's helper modules with esbuild, so the packaged app needs no node_modules and the shared
// logic exists once:
//   desktop/build/phone-server.mjs  desktop/phone/ + vite-plugins/phone-session.ts + ws + selfsigned
//   desktop/build/mcp-server.mjs   desktop/mcp/ + src/mcp (built-in MCP server for AI assistants) + the node registry (src/cli/generated-nodes.ts: `npm run gen`)
//   desktop/build/updater.mjs      desktop/updater.mjs + electron-updater (self-update)
//   desktop/build/mac-updater.mjs  desktop/mac-updater.mjs + the release rules of src/io/updates.ts (self-update on a Mac)
//   desktop/build/addons.mjs        desktop/addons/ (manager, FFmpeg export, splat-train pipeline) + src/cli/encode.ts (codec argument sets,
//                                   VideoWriter) + src/engine/lib/colmap.ts (COLMAP model reader) + fflate
import { isBuiltin } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import { copyManifold, globPlugin } from '../../scripts/build-cli.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const common = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['bufferutil', 'utf-8-validate'], // optional native accelerators of ws
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: 'none',
  logLevel: 'warning',
};

/**
 * The packaged app has no node_modules. A package left out of a bundle but imported at its top stops the whole module from loading
 * there, while everything works in this repository: refuse to build it.
 */
async function build(options) {
  const { metafile } = await esbuild({ ...options, metafile: true });
  for (const [file, out] of Object.entries(metafile.outputs)) {
    const missing = out.imports.filter((i) => i.external && i.kind === 'import-statement' && i.path !== 'electron' && !isBuiltin(i.path)).map((i) => i.path);
    if (missing.length) throw new Error(`${file} imports ${[...new Set(missing)].join(', ')}, which the packaged app does not have. Bundle it, stub it or import it when it is used.`);
  }
}

await build({ ...common, entryPoints: [join(root, 'desktop', 'phone', 'index.mjs')], outfile: join(root, 'desktop', 'build', 'phone-server.mjs') });

// src/cli/encode.ts reaches ffmpeg through ./ffmpeg (a CLI lookup): swap in the desktop shim.
const redirect = {
  name: 'desktop-redirects',
  setup(b) {
    b.onResolve({ filter: /^\.\/ffmpeg$/ }, (a) => (a.importer.endsWith(join('src', 'cli', 'encode.ts')) ? { path: join(root, 'desktop', 'addons', 'shim-ffmpeg.mjs') } : undefined));
  },
};
// sharp (stills of the command line version) is not in the app: a stub, so that modules which import it still load.
const noSharp = {
  name: 'desktop-no-sharp',
  setup(b) {
    b.onResolve({ filter: /^sharp$/ }, () => ({ path: join(root, 'desktop', 'addons', 'stub-sharp.mjs') }));
  },
};
await build({ ...common, entryPoints: [join(root, 'desktop', 'addons', 'index.mjs')], outfile: join(root, 'desktop', 'build', 'addons.mjs'), plugins: [redirect, noSharp] });
// Self-update: electron-updater and its dependencies in one file; 'electron' stays the real module.
await build({ ...common, external: [...common.external, 'electron'], entryPoints: [join(root, 'desktop', 'updater.mjs')], outfile: join(root, 'desktop', 'build', 'updater.mjs') });
await build({ ...common, entryPoints: [join(root, 'desktop', 'mac-updater.mjs')], outfile: join(root, 'desktop', 'build', 'mac-updater.mjs') });
// Built-in MCP server: needs the node registry (generated list) and the preset list, like the CLI bundle.
await build({ ...common, entryPoints: [join(root, 'desktop', 'mcp', 'index.mjs')], outfile: join(root, 'desktop', 'build', 'mcp-server.mjs'), external: [...common.external, 'webgpu', '@ffmpeg-installer/ffmpeg'], plugins: [globPlugin, noSharp] });
console.log('desktop modules bundled');
copyManifold(join(root, 'desktop', 'build')); // recipe booleans in the built-in MCP server
