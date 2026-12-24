/**
 * "Save with media": a project and every file it uses as ONE plain zip (`name.rsmps.zip`), and back.
 *
 *   project.rsmps.json   the project, as Save writes it
 *   media.json           which asset id in the project is which file
 *   media/<n>-<name>     the files, stored without compression
 *
 * Reading one is reading a stranger's file: sizes and counts are capped (what the zip declares AND what it really holds), only the
 * entries the manifest names are unpacked, a name is `media/` plus one plain file name, ids live in Maps, and the project goes through
 * the same `parseProjectText` as a `.rsmps.json`. Files are never written to disk under their zip names.
 *
 * Not packed: live catches of Freeze into Points (camera pictures, they stay on the device that made them) and baked results (the
 * node calculates live until it is baked again). Both are reported or simply redone.
 */
import { Zip, ZipPassThrough, unzipSync, type UnzipFileInfo } from 'fflate';
import type { Registry } from '../engine/define';
import { GROUP_MAX_DEPTH, GROUP_TYPE, groupData } from '../engine/group';
import type { AssetInfo, GraphDoc, NodeInstance } from '../engine/types';
import { parseProjectText, OPEN_FILE_MAX_BYTES } from './projects';
import { stampSave } from './project-upgrade';
import { withPluginRefs } from './plugin-host';

export const PACKAGE_MAX_BYTES = 1.5e9;
const MAX_FILES = 5000;
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const PROJECT_ENTRY = 'project.rsmps.json';
const MANIFEST_ENTRY = 'media.json';
const FORMAT = 'rsmps/media';
const VALUE_DEPTH = 8;

type Kind = AssetInfo['kind'];
export interface PackAsset {
  name: string;
  kind: Kind;
  blob: Blob;
  /** An image sequence: its stills (`blob` is ignored). */
  frames?: Blob[];
  fps?: number;
}
export interface PackOptions {
  signal?: AbortSignal;
  /** 0..1, after every asset. */
  onProgress?: (fraction: number, note: string) => void;
}
export interface PackResult {
  blob: Blob;
  /** Assets put in. */
  files: number;
  /** Assets the project uses that could not be put in. */
  missing: number;
}

/* ------------------------------------------------------------ asset references */

/**
 * Calls `fn` for every asset id the graph uses (groups at any depth) and returns a copy with what it answered: `assets` params, and
 * the `asset` field of list params (timeline clips, scan and stop-motion shots). `catches` is counted apart (see the header).
 */
export function mapAssetRefs(graph: GraphDoc, registry: Pick<Registry, 'get'>, fn: (id: string) => string, onCatch?: (id: string) => void): GraphDoc {
  const value = (v: unknown, catches: boolean, depth: number): unknown => {
    if (depth > VALUE_DEPTH || !v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map((x) => value(x, catches, depth + 1));
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => {
        if (k !== 'asset' || typeof x !== 'string' || !x) return [k, value(x, catches, depth + 1)];
        if (!catches) return [k, fn(x)];
        onCatch?.(x);
        return [k, x];
      }),
    );
  };
  const nodes = (list: readonly NodeInstance[], depth: number): NodeInstance[] =>
    list.map((n) => {
      if (n.type === GROUP_TYPE) {
        if (depth >= GROUP_MAX_DEPTH) return n;
        try {
          return { ...n, params: { ...n.params, nodes: nodes(groupData(n).nodes, depth + 1) } };
        } catch {
          return n; // a damaged group is reported by the loader, not here
        }
      }
      const def = registry.get(n.type);
      if (!def) return n;
      const params: Record<string, unknown> = {};
      for (const [key, v] of Object.entries(n.params ?? {})) {
        const isAssets = (def.params[key] as { type?: string } | undefined)?.type === 'assets';
        params[key] = isAssets && Array.isArray(v) ? v.map((x) => (typeof x === 'string' && x ? fn(x) : x)) : value(v, key === 'catches', 0);
      }
      return { ...n, params };
    });
  return { ...graph, nodes: nodes(graph.nodes, 0) };
}

/** The graph with old asset ids swapped for new ones, in nodes and in the media bins. */
export function remapAssets(graph: GraphDoc, registry: Pick<Registry, 'get'>, ids: ReadonlyMap<string, string>): GraphDoc {
  const to = (id: string) => ids.get(id) ?? id;
  const out = mapAssetRefs(graph, registry, to);
  const media = out.media;
  if (!media) return out;
  return {
    ...out,
    media: {
      ...media,
      assign: Object.fromEntries(Object.entries(media.assign ?? {}).map(([id, bin]) => [to(id), bin])),
      ...(Array.isArray(media.project) ? { project: media.project.map(to) } : {}),
    },
  };
}

/* -------------------------------------------------------------------- packing */

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'video/mp4': 'mp4', 'video/webm': 'webm',
  'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/midi': 'mid',
};
const TYPE_BY_EXT: Record<string, string> = Object.fromEntries(Object.entries(EXT_BY_TYPE).map(([t, e]) => [e, t]));

/** A file name that is safe inside a zip, with an extension (recordings have none; the library goes by it). */
function safeName(name: string, type: string): string {
  // eslint-disable-next-line no-control-regex
  let s = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1).replace(/[:*?"<>|\u0000-\u001f]/g, '_').replace(/^[.\s]+/, '');
  if (!/\.[A-Za-z0-9]{1,5}$/.test(s)) s = `${s || 'file'}${EXT_BY_TYPE[type] ? `.${EXT_BY_TYPE[type]}` : ''}`;
  return s.length > 80 ? s.slice(-80).replace(/^[.\s]+/, '') : s;
}

interface ManifestEntry {
  id: string;
  name: string;
  kind: Kind;
  type?: string;
  file?: string;
  frames?: string[];
  fps?: number;
}

export async function packProject(graph: GraphDoc, registry: Pick<Registry, 'get'>, readAsset: (id: string) => Promise<PackAsset | null>, opts: PackOptions = {}): Promise<PackResult> {
  const ids = new Set<string>();
  const catches = new Set<string>();
  mapAssetRefs(graph, registry, (id) => (ids.add(id), id), (id) => catches.add(id));
  const chunks: Uint8Array[] = [];
  let failure: Error | null = null;
  let bytes = 0;
  let entries = 0;
  const zip = new Zip((err, chunk) => {
    if (err) failure = err;
    else {
      chunks.push(chunk);
      bytes += chunk.length;
    }
  });
  const tooBig = () => new Error(`The project and its media are too big for one file (over ${PACKAGE_MAX_BYTES / 1e9} GB).`);
  const add = (path: string, data: Uint8Array) => {
    if (bytes + data.length > PACKAGE_MAX_BYTES || ++entries > MAX_FILES) throw tooBig();
    const f = new ZipPassThrough(path);
    zip.add(f);
    f.push(data, true);
    if (failure) throw failure;
  };
  const enc = new TextEncoder();
  const text = JSON.stringify(stampSave(withPluginRefs(graph)), null, 2);
  const projectBytes = enc.encode(text);
  if (projectBytes.length > OPEN_FILE_MAX_BYTES) throw new Error('The project itself is too large to save.');
  add(PROJECT_ENTRY, projectBytes);
  const media: ManifestEntry[] = [];
  let missing = catches.size;
  let n = 0;
  let done = 0;
  const put = async (blob: Blob, name: string) => {
    const path = `media/${++n}-${safeName(name, blob.type)}`;
    add(path, new Uint8Array(await blob.arrayBuffer()));
    return path;
  };
  for (const id of ids) {
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const a = await readAsset(id);
    if (!a) missing++;
    else if (a.frames?.length) {
      const frames: string[] = [];
      for (const f of a.frames) frames.push(await put(f, `${a.name}-frame`));
      media.push({ id, name: a.name, kind: a.kind, type: a.frames[0].type || undefined, frames, fps: a.fps });
    } else media.push({ id, name: a.name, kind: a.kind, type: a.blob.type || undefined, file: await put(a.blob, a.name) });
    opts.onProgress?.((++done / ids.size) * 0.98, `Packing file ${done} of ${ids.size}`);
  }
  add(MANIFEST_ENTRY, enc.encode(JSON.stringify({ format: FORMAT, version: 1, media }, null, 2)));
  zip.end();
  if (failure) throw failure;
  opts.onProgress?.(1, 'Done');
  return { blob: new Blob(chunks as BlobPart[], { type: 'application/zip' }), files: media.length, missing };
}

/* ------------------------------------------------------------------ unpacking */

export interface UnpackedAsset {
  /** The id the project uses for it. */
  id: string;
  name: string;
  kind: string;
  type: string;
  /** One file, or the stills of an image sequence. */
  parts: { name: string; bytes: Uint8Array }[];
  sequence: boolean;
  fps: number;
}
export interface Unpacked {
  graph: GraphDoc;
  media: UnpackedAsset[];
  /** Files the project uses that are not in the package. */
  missing: number;
}

export const isZip = (b: Uint8Array): boolean => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) && (b[3] === 4 || b[3] === 6);

// eslint-disable-next-line no-control-regex
const ENTRY_RE = /^media\/(?!\.{1,2}$)[^/\\\u0000-\u001f]{1,200}$/;

export interface UnpackOptions {
  registry?: Pick<Registry, 'get'>;
  notes?: string[];
  /** Lower limits, for tests. */
  maxBytes?: number;
  maxFiles?: number;
}

export function unpackProject(bytes: Uint8Array, fileName = 'This file', opts: UnpackOptions = {}): Unpacked {
  const maxBytes = opts.maxBytes ?? PACKAGE_MAX_BYTES;
  const maxFiles = opts.maxFiles ?? MAX_FILES;
  const tooBig = () => new Error(`"${fileName}" is too large to open.`);
  if (bytes.length > maxBytes) throw tooBig();
  const read = (want: (f: UnzipFileInfo) => boolean): Map<string, Uint8Array> => {
    let count = 0;
    let total = 0;
    const declared = new Map<string, number>();
    let out: Record<string, Uint8Array>;
    try {
      out = unzipSync(bytes, {
        filter: (f) => {
          if (++count > maxFiles) throw tooBig();
          if (!want(f)) return false;
          // a stored entry holds `size` bytes, a deflated one unpacks into `originalSize`: both count
          total += Math.max(f.size, f.originalSize);
          if (total > maxBytes) throw tooBig();
          declared.set(f.name, f.originalSize);
          return true;
        },
      });
    } catch (err) {
      if (err instanceof Error && err.message === tooBig().message) throw err;
      throw new Error(`"${fileName}" is damaged: it could not be unpacked.`);
    }
    for (const [name, data] of Object.entries(out)) if (data.length !== declared.get(name)) throw new Error(`"${fileName}" is damaged: a file in it is not the size it says.`);
    return new Map(Object.entries(out));
  };

  const head = read((f) => {
    if (f.name !== PROJECT_ENTRY && f.name !== MANIFEST_ENTRY) return false;
    if (f.originalSize > (f.name === PROJECT_ENTRY ? OPEN_FILE_MAX_BYTES : MAX_MANIFEST_BYTES)) throw tooBig();
    return true;
  });
  const project = head.get(PROJECT_ENTRY);
  if (!project) throw new Error(`"${fileName}" has no ${PROJECT_ENTRY} in it, so it is not a project saved with media.`);
  const dec = new TextDecoder();
  const graph = parseProjectText(dec.decode(project), fileName, opts);

  const bad = () => new Error(`"${fileName}" has a damaged list of media (${MANIFEST_ENTRY}).`);
  let manifest: { format?: unknown; media?: unknown };
  try {
    manifest = JSON.parse(dec.decode(head.get(MANIFEST_ENTRY)));
  } catch {
    throw bad();
  }
  if (!manifest || manifest.format !== FORMAT || !Array.isArray(manifest.media) || manifest.media.length > maxFiles) throw bad();
  const entries: { e: Record<string, unknown>; files: string[] }[] = [];
  const wanted = new Set<string>();
  const seen = new Set<string>();
  for (const raw of manifest.media as unknown[]) {
    const e = raw as Record<string, unknown>;
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id || e.id.length > 1024 || seen.has(e.id)) continue;
    const files = Array.isArray(e.frames) ? e.frames : [e.file];
    if (!files.length || files.length > maxFiles || !files.every((f): f is string => typeof f === 'string' && ENTRY_RE.test(f))) continue;
    seen.add(e.id);
    entries.push({ e, files });
    for (const f of files) wanted.add(f);
  }
  const data = read((f) => wanted.has(f.name));
  const media: UnpackedAsset[] = [];
  for (const { e, files } of entries) {
    const parts = files.map((f) => ({ name: f.slice('media/'.length).replace(/^\d+-/, ''), bytes: data.get(f) }));
    if (!parts.every((p): p is { name: string; bytes: Uint8Array } => !!p.bytes)) continue;
    const ext = parts[0].name.slice(parts[0].name.lastIndexOf('.') + 1).toLowerCase();
    const given = typeof e.type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(e.type) ? e.type : '';
    // the name the library shows: the original one, with the extension it was stored under when it had none
    const original = typeof e.name === 'string' && e.name ? e.name.slice(0, 200) : parts[0].name;
    const sequence = Array.isArray(e.frames);
    const name = sequence || /\.[A-Za-z0-9]{1,5}$/.test(original) ? original : parts[0].name;
    media.push({ id: e.id as string, name, kind: typeof e.kind === 'string' ? e.kind : '', type: given || TYPE_BY_EXT[ext] || '', parts, sequence, fps: typeof e.fps === 'number' && e.fps > 0 && e.fps <= 1000 ? e.fps : 12 });
  }
  // what the project names and the package does not bring
  const have = new Set(media.map((m) => m.id));
  const missing = new Set<string>();
  if (opts.registry) mapAssetRefs(graph, opts.registry, (id) => (have.has(id) || missing.add(id), id));
  return { graph, media, missing: missing.size };
}

/* ------------------------------------------------------------------ into Media */

/** What importing needs of the media library. */
export interface PackageLibrary {
  list(): AssetInfo[];
  assetRecord(id: string): { blob: Blob } | null;
  add(files: File[]): Promise<AssetInfo[]>;
  addSequence(name: string, frames: Blob[], fps: number): Promise<AssetInfo>;
}

/** Put a package's files into Media and return its project pointing at them. A file already there (name and size) is used again. */
export async function importProjectPackage(bytes: Uint8Array, library: PackageLibrary, registry: Pick<Registry, 'get'>, fileName = 'This file', notes?: string[]): Promise<{ graph: GraphDoc; missing: number }> {
  const pack = unpackProject(bytes, fileName, { registry, notes });
  const ids = new Map<string, string>();
  let failed = 0;
  for (const m of pack.media) {
    try {
      const blobs = m.parts.map((p) => new Blob([p.bytes as BlobPart], { type: m.type }));
      if (m.sequence) ids.set(m.id, (await library.addSequence(m.name, blobs, m.fps)).id);
      else {
        const same = library.list().find((a) => a.name === m.name && a.kind === m.kind && library.assetRecord(a.id)?.blob.size === blobs[0].size);
        const info = same ?? (await library.add([new File([blobs[0]], m.name, { type: m.type })]))[0];
        if (info) ids.set(m.id, info.id);
        else failed++;
      }
    } catch (err) {
      console.warn(`"${m.name}" could not be added to Media:`, err);
      failed++;
    }
  }
  return { graph: remapAssets(pack.graph, registry, ids), missing: pack.missing + failed };
}
