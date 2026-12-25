/**
 * A project and the files of this computer it uses: packed as one "Save with media" file (scripts/pack-project and the MCP server),
 * unpacked into temporary files, and `media` put into nodes. See src/mcp/local-media.ts.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type { Registry } from '../engine/define';
import { setParam } from '../engine/graph';
import { readDrafts, writeDrafts, MAX_PICTURES } from '../engine/lib/project-list';
import { PROJECT_LIST_TYPE } from '../engine/lib/project-list-port';
import type { AssetInfo, AssetsParam, GraphDoc } from '../engine/types';
import { PACKAGE_MAX_BYTES, mapAssetRefs, packProject, remapAssets, unpackProject } from '../io/project-package';
import type { LocalMedia } from '../mcp/local-media';
import { keepMedia } from '../mcp/media-guard';
import { expandInputs, sequenceFiles } from './media';
import { assignInputs, findNode } from './prepare';

// only media files are ever read: a project from somebody else cannot name a private file and have it packed
export const PACK_KINDS: Record<string, AssetInfo['kind']> = {
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', avif: 'image', bmp: 'image', svg: 'image',
  mp4: 'video', webm: 'video', mov: 'video', mkv: 'video', wav: 'audio', mp3: 'audio', m4a: 'audio', ogg: 'audio', flac: 'audio',
  mid: 'midi', midi: 'midi', glb: 'model', gltf: 'model', vrm: 'model', obj: 'model', cube: 'lut', ply: 'splat', splat: 'splat',
  srt: 'subtitles', vtt: 'subtitles', woff2: 'font', woff: 'font', ttf: 'font', otf: 'font',
};

const kindOf = (path: string): AssetInfo['kind'] | undefined => PACK_KINDS[extname(path).slice(1).toLowerCase()];
const blobOf = (path: string) => new Blob([readFileSync(path)]);

/** A graph whose ids are file paths (from `base`) as one file. Ids are renamed first, so the folders are not in the result. */
export async function packFiles(graph: GraphDoc, registry: Registry, base = '.'): Promise<{ bytes: Uint8Array; files: number; lost: string[] }> {
  const paths = new Map<string, string>();
  const short = new Map<string, string>();
  mapAssetRefs(graph, registry, (id) => {
    if (!short.has(id)) {
      short.set(id, `a_${short.size + 1}`);
      paths.set(short.get(id)!, id);
    }
    return id;
  });
  const lost: string[] = [];
  const res = await packProject(remapAssets(graph, registry, short), registry, async (id) => {
    const path = paths.get(id) ?? id;
    try {
      const file = resolve(base, path);
      // an image sequence is a folder of stills
      if (statSync(file).isDirectory()) {
        const frames = sequenceFiles(file).filter((f) => kindOf(f) === 'image');
        if (!frames.length) throw new Error('no stills');
        return { name: basename(file), kind: 'video', blob: new Blob([]), frames: frames.map(blobOf), fps: graph.project.fps };
      }
      const kind = kindOf(path);
      if (!kind) throw new Error('not a media file');
      return { name: basename(path), kind, blob: blobOf(file) };
    } catch {
      lost.push(path);
      return null;
    }
  });
  return { bytes: new Uint8Array(await res.blob.arrayBuffer()), files: res.files, lost };
}

/** A name from a stranger's zip as a plain file name here. */
const plainName = (name: string) => basename(name).replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(-80).replace(/^[. ]+/, '') || 'file';

/** `expand` turns paths into ids: the desktop app's server has its own, which stays in the chosen folder (../mcp/folder-media.ts). */
export function createLocalMedia(registry: Registry, expand: typeof expandInputs = expandInputs): LocalMedia {
  let temp = '';
  /** Unpacked files stay until the server ends: a background clip still reads them. */
  const folder = (parts: readonly Uint8Array[]): string => {
    if (!temp) {
      temp = mkdtempSync(join(tmpdir(), 'rsmps-media-'));
      process.once('exit', () => rmSync(temp, { recursive: true, force: true }));
    }
    const hash = createHash('sha256');
    for (const p of parts) hash.update(p);
    return join(temp, hash.digest('hex').slice(0, 16));
  };
  const files = (paths: string[], accept: AssetsParam['accept']): string[] => {
    const skipped: string[] = [];
    const ids = expand(paths, { accept, skipped });
    if (skipped.length) throw new Error(`${skipped.map((f) => basename(f)).join(', ')}: not a file this takes.`);
    return ids;
  };
  return {
    files,
    async open(given) {
      const path = resolve(given);
      let bytes: Uint8Array;
      try {
        const info = statSync(path);
        if (!info.isFile() || info.size > PACKAGE_MAX_BYTES) throw new Error('not a file of a size that opens');
        bytes = readFileSync(path);
      } catch {
        throw new Error(`Cannot read the file ${path}.`);
      }
      const pack = unpackProject(bytes, basename(path), { registry });
      const ids = new Map<string, string>();
      for (const m of pack.media) {
        const dir = folder(m.parts.map((p) => p.bytes));
        if (m.sequence) {
          const seq = join(dir, plainName(m.name));
          mkdirSync(seq, { recursive: true });
          m.parts.forEach((p, i) => {
            if (kindOf(p.name) === 'image') writeFileSync(join(seq, `frame_${String(i + 1).padStart(5, '0')}${extname(p.name).toLowerCase()}`), p.bytes);
          });
          ids.set(m.id, seq);
        } else {
          const name = plainName(m.parts[0].name);
          if (!kindOf(name)) continue;
          const file = join(dir, name);
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, m.parts[0].bytes);
          ids.set(m.id, file);
        }
      }
      return { path, graph: keepMedia(pack.graph, registry, (id) => ids.get(id) ?? null), missing: pack.missing };
    },
    assign(graph, media) {
      let g = graph;
      for (const [ref, paths] of Object.entries(media)) {
        const node = findNode(g, ref);
        if (node.type !== PROJECT_LIST_TYPE) {
          g = assignInputs(g, registry, { positional: [], targeted: [{ node: node.id, paths }], expand }).graph;
          continue;
        }
        const drafts = readDrafts(node.params.items, node.params.pictures, node.params.subjects);
        const last = drafts[drafts.length - 1];
        const ids = files(paths, 'image-video');
        if (last.pictures.length + ids.length > MAX_PICTURES) throw new Error(`A project holds ${MAX_PICTURES} pictures at most.`);
        last.pictures = [...last.pictures, ...ids];
        for (const [key, v] of Object.entries(writeDrafts(drafts))) g = setParam(g, node.id, key, v);
      }
      return g;
    },
    pack: (graph) => packFiles(graph, registry),
  };
}
