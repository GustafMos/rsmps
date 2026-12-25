/**
 * Media files for the desktop app's server: only from inside the folder the person chose, every file through the checks of
 * ./files.ts, and again when it is read. A graph names a file by a made-up id that only this object knows, never by its path: a
 * path written into a graph by an assistant names nothing here.
 */
import { createHash, randomBytes } from 'node:crypto';
import { basename, extname, join } from 'node:path';
import { isSupportedMedia, naturalCompare, type expandInputs } from '../cli/media';
import { PACK_KINDS, createLocalMedia } from '../cli/project-files';
import type { Registry } from '../engine/define';
import type { AssetInfo, GraphDoc } from '../engine/types';
import { PACKAGE_MAX_BYTES, packProject, unpackProject } from '../io/project-package';
import type { FolderFiles } from './files';
import type { LocalMedia } from './local-media';
import { keepMedia, mediaIds } from './media-guard';

export const MAX_FILE_BYTES = 512 * 1024 * 1024;
export const MAX_PROJECT_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_FILES = 1000;

/** One file of a drawing job (desktop/draw.mjs). */
export interface JobMedia {
  id: string;
  name: string;
  sequence?: boolean;
  fps?: number;
  parts: { name: string; read(): Promise<Uint8Array> }[];
}

interface Asset extends JobMedia {
  kind: AssetInfo['kind'];
  size: number;
}

export interface FolderMedia extends LocalMedia {
  /** The files `graph` names, for a drawing window. */
  forJob(graph: GraphDoc): JobMedia[];
}

type Found = { path: string; size: number; mtimeMs: number };

const newId = () => `local_${randomBytes(9).toString('hex')}`;
const kindOf = (name: string): AssetInfo['kind'] | undefined => PACK_KINDS[extname(name).slice(1).toLowerCase()];
const tooBig = (name: string) => new Error(`${name} is larger than 512 MB: too big to use here.`);
const tooMuch = () => new Error('The media of this project is more than 2 GB together: too much. Use fewer or smaller files.');

export function createFolderMedia(registry: Registry, files: FolderFiles): FolderMedia {
  /** Every file that has an id: from the folder (read when used) or out of a .rsmps.zip (held in memory). */
  const assets = new Map<string, Asset>();
  /** A file of the folder that has not changed keeps its id. */
  const known = new Map<string, string>();
  /** The ids of files held in memory, oldest first. */
  const held: string[] = [];
  /** What `prepare` found at each path named: its files (several for a folder), or why not. */
  const seen = new Map<string, Found[] | Error>();

  const look = async (path: string): Promise<Found[]> => {
    const at = await files.find(path);
    if (!at.directory) return [at];
    const out: Found[] = [];
    for (const name of (await files.list(at.path)).sort(naturalCompare)) {
      if (!kindOf(name)) continue;
      // a link or a name that is not allowed is left out, as a folder inside is
      const file = await files.find(join(at.path, name)).catch(() => null);
      if (file && !file.directory) out.push(file);
      if (out.length > MAX_FILES) throw new Error(`${path} holds more than ${MAX_FILES} media files.`);
    }
    if (!out.length) throw new Error(`No supported media files in folder: ${path}`);
    return out;
  };

  const idOf = (file: Found): string => {
    const name = basename(file.path);
    const kind = kindOf(name);
    if (!kind) throw new Error(`${name}: not a file this takes.`);
    if (file.size > MAX_FILE_BYTES) throw tooBig(name);
    const key = `${file.path}|${file.size}|${file.mtimeMs}`;
    let id = known.get(key);
    if (!id) {
      id = newId();
      known.set(key, id);
      assets.set(id, { id, name, kind, size: file.size, parts: [{ name, read: () => files.read(file.path, MAX_FILE_BYTES) }] });
    }
    return id;
  };

  const expand: typeof expandInputs = (paths, opts = {}) =>
    paths.flatMap((raw) => {
      const found = seen.get(raw);
      if (found instanceof Error) throw found;
      if (!found) throw new Error(`Input not found: ${raw}`);
      return found.flatMap((f) => {
        if (isSupportedMedia(f.path, opts.accept)) return [idOf(f)];
        opts.skipped?.push(f.path);
        return [];
      });
    });

  const used = (graph: GraphDoc): Asset[] => {
    const list = [...mediaIds(graph, registry)].flatMap((id) => assets.get(id) ?? []);
    if (list.reduce((n, a) => n + a.size, 0) > MAX_PROJECT_BYTES) throw tooMuch();
    return list;
  };

  const local = createLocalMedia(registry, expand);
  return {
    pathHint: 'Your own pictures and videos from the folder the person chose, for media slots: { node_id: ["a.jpg", "trip"] } (a folder there also works; a Project List gets them added to its pictures). Kept only in a .rsmps.zip.',
    async prepare(paths) {
      for (const path of paths) seen.set(path, await look(path).catch((err: unknown) => (err instanceof Error ? err : new Error(String(err)))));
    },
    files: local.files,
    assign(graph, media) {
      const out = local.assign(graph, media);
      used(out);
      return out;
    },
    async open(given) {
      const at = await files.find(given);
      if (at.directory || !/\.rsmps\.zip$/i.test(at.path)) throw new Error(`${JSON.stringify(given)} is not a .rsmps.zip file.`);
      if (at.size > PACKAGE_MAX_BYTES) throw new Error(`${basename(at.path)} is too large to open.`);
      // unpacked in memory: nothing is written, and names inside the zip are never used as paths
      const pack = unpackProject(await files.read(at.path, PACKAGE_MAX_BYTES), basename(at.path), { registry, maxBytes: PACKAGE_MAX_BYTES });
      const ids = new Map<string, string>();
      const fresh: Asset[] = [];
      for (const m of pack.media) {
        const parts = m.parts.filter((p) => kindOf(p.name));
        if (!parts.length || (m.sequence && parts.some((p) => kindOf(p.name) !== 'image'))) continue;
        if (parts.some((p) => p.bytes.length > MAX_FILE_BYTES)) throw tooBig(m.name);
        // the same file opened again keeps its id, so it is held once
        const hash = createHash('sha256');
        for (const p of parts) hash.update(`${p.name}|${p.bytes.length}|`).update(p.bytes);
        const id = `local_${hash.digest('hex').slice(0, 18)}`;
        ids.set(m.id, id);
        if (assets.has(id) || fresh.some((a) => a.id === id)) continue;
        fresh.push({
          id,
          name: m.sequence || kindOf(m.name) ? basename(m.name) : parts[0].name,
          kind: m.sequence ? 'video' : kindOf(parts[0].name)!,
          ...(m.sequence ? { sequence: true, fps: m.fps } : {}),
          size: parts.reduce((n, p) => n + p.bytes.length, 0),
          parts: parts.map((p) => ({ name: p.name, read: async () => p.bytes })),
        });
      }
      for (const a of fresh) {
        assets.set(a.id, a);
        held.push(a.id);
      }
      // projects opened long ago are let go: what stays in memory is one project's limit
      let size = held.reduce((n, id) => n + assets.get(id)!.size, 0);
      while (size > MAX_PROJECT_BYTES && held.length > fresh.length) {
        const id = held.shift()!;
        size -= assets.get(id)!.size;
        assets.delete(id);
      }
      return { path: at.path, graph: keepMedia(pack.graph, registry, (id) => ids.get(id) ?? null), missing: pack.missing };
    },
    async pack(graph) {
      const lost: string[] = [];
      used(graph);
      const res = await packProject(graph, registry, async (id) => {
        const a = assets.get(id);
        if (!a) {
          lost.push(id);
          return null;
        }
        try {
          const blobs: Blob[] = [];
          for (const p of a.parts) blobs.push(new Blob([(await p.read()) as BlobPart]));
          return a.sequence ? { name: a.name, kind: a.kind, blob: new Blob([]), frames: blobs, fps: a.fps } : { name: a.name, kind: a.kind, blob: blobs[0] };
        } catch {
          lost.push(a.name);
          return null;
        }
      });
      return { bytes: new Uint8Array(await res.blob.arrayBuffer()), files: res.files, lost };
    },
    forJob: (graph) => used(graph).map(({ id, name, sequence, fps, parts }) => ({ id, name, ...(sequence ? { sequence, fps } : {}), parts })),
  };
}
