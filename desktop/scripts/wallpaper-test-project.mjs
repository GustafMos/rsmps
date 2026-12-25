// A small moving project, packed with packGame as "File > Set as wallpaper" does it: what the wallpaper's checks put on screen.
// Loads the TypeScript sources through Vite, so it runs from the repository only.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** @returns {Promise<{ game: object, media: Record<string, Uint8Array> }>} */
export async function testProject(title = 'Wallpaper test') {
  const { createServer } = await import('vite');
  const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { Registry } = await server.ssrLoadModule('/src/engine/define.ts');
    const { registerBuiltins } = await server.ssrLoadModule('/src/engine/nodes/index.ts');
    const { meltingSunGraph } = await server.ssrLoadModule('/src/io/templates-looks.ts');
    const { packGame } = await server.ssrLoadModule('/src/io/web-game.ts');
    const registry = new Registry();
    registerBuiltins(registry);
    const { game, media } = await packGame(meltingSunGraph(), registry, { assetRecord: () => null }, title);
    return { game, media };
  } finally {
    await server.close();
  }
}
