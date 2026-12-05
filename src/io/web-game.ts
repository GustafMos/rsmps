/**
 * Export a game as a playable web game: a .zip with an index.html (the game runtime, built as the `play` entry) next to `game.json` (the
 * project) and `media/` (only the files the game uses). The zip can be opened from any web server, or uploaded to itch.io as an HTML5 game.
 *
 * This file packs and unpacks the game itself (pure, no DOM); `fetchRuntime` / `buildWebGameZip` add the runtime files, which the app
 * reads from its own address (the build writes `play-manifest.json`, see vite-plugins/play-manifest.ts).
 */
import { zipSync, type Zippable } from 'fflate';
import type { Registry } from '../engine/define';
import { enabledOutputs, outputNodes } from '../engine/graph';
import type { AssetInfo, GraphDoc } from '../engine/types';
import { assetIdsOf } from './asset-ids';

export const WEB_GAME_VERSION = 1;
export const GAME_JSON = 'game.json';
export const PLAY_MANIFEST = 'play-manifest.json';

/** One media file of the game, as game.json lists it. `file` is relative to the game's folder; `frames` replaces it for an image sequence. */
export interface PackedAsset {
  info: AssetInfo;
  file?: string;
  type?: string;
  frames?: string[];
}

export interface GameFile {
  v: number;
  title: string;
  /** The whole project (nodes, wires, settings). */
  graph: GraphDoc;
  /** The Output node whose picture is the game. */
  output: string;
  assets: PackedAsset[];
}

/** What packing needs from the media library. */
export interface AssetSource {
  assetRecord(id: string): { info: AssetInfo; blob: Blob; frames?: Blob[] } | null;
}

const EXT_BY_MIME: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
const safeExt = (name: string): string => {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(name);
  return m ? m[1]!.toLowerCase() : 'bin';
};

/** The Output node that shows the game's picture: the first one that is switched on and takes a picture. */
export function gameOutputId(graph: GraphDoc, registry: Registry): string | null {
  const takesImage = (type: string): boolean => Object.values(registry.get(type)?.inputs ?? {}).some((i) => (i as { type: string }).type === 'image');
  const pick = enabledOutputs(graph, registry).find((n) => takesImage(n.type)) ?? outputNodes(graph, registry).find((n) => takesImage(n.type));
  return pick?.id ?? null;
}

export interface PackedGame {
  game: GameFile;
  /** Files to put in the zip, by path (game.json is added by `zipGame`). */
  media: Record<string, Uint8Array>;
  /** Media the graph names that the library no longer has. */
  missing: string[];
}

/** Collect the game and ONLY the media it uses. Throws a plain-words Error when there is no picture output. */
export async function packGame(graph: GraphDoc, registry: Registry, library: AssetSource, title: string): Promise<PackedGame> {
  const output = gameOutputId(graph, registry);
  if (!output) throw new Error('This game has no Output node showing a picture. Add one and connect your game to it, then export again.');
  const media: Record<string, Uint8Array> = {};
  const assets: PackedAsset[] = [];
  const missing: string[] = [];
  for (const id of assetIdsOf(graph, registry)) {
    const rec = library.assetRecord(id);
    if (!rec) {
      missing.push(id);
      continue;
    }
    const safe = id.replace(/[^A-Za-z0-9_-]/g, '_');
    if (rec.frames?.length) {
      const frames: string[] = [];
      for (let i = 0; i < rec.frames.length; i++) {
        const f: Blob = rec.frames[i]!;
        const path = `media/${safe}/${String(i + 1).padStart(5, '0')}.${EXT_BY_MIME[f.type] ?? 'png'}`;
        media[path] = new Uint8Array(await f.arrayBuffer());
        frames.push(path);
      }
      assets.push({ info: rec.info, frames });
    } else {
      const path = `media/${safe}.${safeExt(rec.info.name)}`;
      media[path] = new Uint8Array(await rec.blob.arrayBuffer());
      assets.push({ info: rec.info, file: path, type: rec.blob.type || undefined });
    }
  }
  return { game: { v: WEB_GAME_VERSION, title, graph, output, assets }, media, missing };
}

/** Parse game.json text; throws a plain Error when it is not a game file. */
export function parseGameFile(text: string): GameFile {
  const raw = JSON.parse(text) as Partial<GameFile>;
  if (!raw || typeof raw !== 'object' || raw.v !== WEB_GAME_VERSION || !raw.graph || !Array.isArray(raw.graph.nodes) || typeof raw.output !== 'string') {
    throw new Error('This game file is not in a format this player understands.');
  }
  return { v: raw.v, title: String(raw.title ?? 'Game'), graph: raw.graph, output: raw.output, assets: Array.isArray(raw.assets) ? raw.assets : [] };
}

/** The runtime files named by the build, as paths under the app's own address (play.html first). */
export interface PlayManifest {
  entry: string;
  files: string[];
}

const COMPRESSIBLE = /\.(js|mjs|json|html|css|svg|wasm|txt|obj|gltf)$/i;

/** The zip: runtime files and media as they are, JavaScript / JSON / text deflated. */
export function zipGame(game: GameFile, media: Record<string, Uint8Array>, runtime: Record<string, Uint8Array>): Uint8Array {
  const enc = new TextEncoder();
  const z: Zippable = {};
  for (const [path, data] of Object.entries(runtime)) z[path] = [data, { level: COMPRESSIBLE.test(path) ? 6 : 0 }];
  for (const [path, data] of Object.entries(media)) z[path] = [data, { level: COMPRESSIBLE.test(path) ? 6 : 0 }];
  z[GAME_JSON] = [enc.encode(JSON.stringify(game)), { level: 6 }];
  return zipSync(z);
}

/** Read the runtime files from where the app itself is served. `play.html` becomes `index.html`. */
export async function fetchRuntime(base: string, fetcher: typeof fetch = fetch): Promise<Record<string, Uint8Array>> {
  const get = async (path: string): Promise<Uint8Array> => {
    const res = await fetcher(new URL(path, base).href);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  let manifest: PlayManifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(await get(PLAY_MANIFEST))) as PlayManifest;
  } catch {
    throw new Error('Web game export works in the installed or online app, not in a development copy.');
  }
  const out: Record<string, Uint8Array> = {};
  await Promise.all(
    manifest.files.map(async (f) => {
      out[f === manifest.entry ? 'index.html' : f] = await get(f);
    }),
  );
  return out;
}

export async function buildWebGameZip(graph: GraphDoc, registry: Registry, library: AssetSource, title: string, base: string, fetcher?: typeof fetch): Promise<{ zip: Uint8Array; missing: string[] }> {
  const runtime = await fetchRuntime(base, fetcher);
  const packed = await packGame(graph, registry, library, title);
  return { zip: zipGame(packed.game, packed.media, runtime), missing: packed.missing };
}
