import type { OutputAsset, OutputChunk } from "rollup";
import type { PluginOption } from "vite";

/**
 * Writes `play-manifest.json` next to the built app: every file the web game runtime (play.html) needs, so the app can pack a game
 * into a zip at export time by reading them from its own address. The list is what play.html imports (statically or lazily), the
 * stylesheets and other files those chunks name (workers, WebAssembly), followed to the end. Source maps are left out.
 */
export function playManifest(entryName = "play"): PluginOption {
  return {
    name: "rsmps-play-manifest",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_o, bundle) {
        const entry = Object.values(bundle).find(
          (b): b is OutputChunk =>
            b.type === "chunk" && b.isEntry && b.name === entryName,
        );
        const page = Object.values(bundle).find(
          (b): b is OutputAsset =>
            b.type === "asset" && b.fileName === `${entryName}.html`,
        );
        if (!entry || !page) return;
        const all = Object.keys(bundle).filter((f) => !f.endsWith(".map"));
        const base = (f: string) => f.slice(f.lastIndexOf("/") + 1);
        const byBase = new Map<string, string[]>();
        for (const f of all)
          byBase.set(base(f), [...(byBase.get(base(f)) ?? []), f]);
        const seen = new Set<string>([page.fileName]);
        const queue: string[] = [entry.fileName];
        // Only explicit file references count: `new URL("file", import.meta.url)` (workers, worklets, WebAssembly, `?url` files) and
        // `url(file)` in a stylesheet. Chunk imports (static and dynamic) are followed through the bundle's own import lists.
        const scanText = (text: string, css: boolean) => {
          const re = css
            ? /url\(\s*["']?([^"')\s]+)["']?\s*\)/g
            : /new\s+URL\(\s*["'`]([^"'`]+)["'`]\s*,\s*import\.meta\.url/g;
          for (const m of text.matchAll(re)) {
            for (const f of byBase.get(base(m[1]!.split(/[?#]/)[0]!)) ?? [])
              if (f.startsWith("assets/") && !seen.has(f)) queue.push(f);
          }
        };
        while (queue.length) {
          const f = queue.pop()!;
          if (seen.has(f)) continue;
          const item = bundle[f];
          if (!item) continue;
          seen.add(f);
          if (item.type === "chunk") {
            queue.push(...item.imports, ...item.dynamicImports);
            const meta = (
              item as unknown as {
                viteMetadata?: {
                  importedCss: Set<string>;
                  importedAssets: Set<string>;
                };
              }
            ).viteMetadata;
            if (meta) queue.push(...meta.importedCss); // other assets are followed only through an explicit `new URL(...)` in the code
            scanText(item.code, false);
          } else if (/\.css$/.test(f)) scanText(String(item.source), true);
        }
        const files = [...seen].filter(
          (f) => f in bundle && !f.endsWith(".map"),
        );
        this.emitFile({
          type: "asset",
          fileName: "play-manifest.json",
          source: JSON.stringify({ entry: page.fileName, files }),
        });
      },
    },
  };
}
