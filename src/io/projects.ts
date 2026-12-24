/**
 * ProjectStore: autosave, `.rsmps.json` files and presets.
 * Presets are graphs without media (asset lists are emptied on save). Built-in presets are the JSON
 * files in src/io/presets (none is fine).
 */
import type { Registry } from '../engine/define';
import { validateGraph } from '../engine/graph';
import { DEFAULT_PROJECT, type GraphDoc, type ProjectSettings } from '../engine/types';
import { SHARE_LIMITS, ShareError, clampProject, loopNote, safeClone } from './share';
import { withoutIllegalCycles } from '../engine/cycles';
import type { ProjectStore } from './api';
import type { ScanSession } from './api';
import { ProjectSession, type OpenProject } from './session';
import { idbAll, idbDelete, idbGet, idbPut } from './db';
import { errorMessage, uniqueId } from './util';
import { BackupStore, type BackupInfo } from './backups';
import { mirrorBackup } from './desktop-backups';
import { parseMidiMap } from '../engine/lib/midi-map';
import { parseFaders } from '../engine/lib/viewer-faders';
import { catchesOf } from '../engine/lib/freeze-catch-list';
import { EDITION_MAX, MADE_WITH_RE, currentEdition, stampSave } from './project-upgrade';
import { parseProjectPlugins, withPluginRefs } from './plugin-host';
import { GROUP_MAX_DEPTH, GROUP_TYPE, groupData } from '../engine/group';

const AUTOSAVE_DELAY_MS = 400;
/** A project file bigger than this is refused before it is read (a phone would run out of memory). */
export const OPEN_FILE_MAX_BYTES = 50 * 1024 * 1024;
/** Generous safety limits for a project file: it holds the user's own media lists and results, so only absurd sizes are refused. */
const OPEN_LIMITS = { maxDepth: 200, maxKeys: 5_000_000, maxString: 20_000_000, maxArray: 2_000_000 };

const FILE_TYPES = [{ description: 'RSMPS project', accept: { 'application/json': ['.rsmps.json', '.json'] } }];
/** Opening also takes a project saved with its media (io/project-package.ts). */
const OPEN_TYPES = [{ description: 'RSMPS project', accept: { 'application/json': ['.rsmps.json', '.json'], 'application/zip': ['.zip'] } }];

interface StoredPreset {
  id: string;
  name: string;
  graph: GraphDoc;
  thumbnail?: Blob;
  created: number;
}

const builtinModules = import.meta.glob('./presets/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

/**
 * Text of a project file -> graph. Safety only (the file is the user's own, so media, results and devices stay): size cap, own keys
 * only (`__proto__` / `constructor` / `prototype` dropped), non-finite numbers, depth and size budgets, then `parseGraph`.
 */
export function parseProjectText(text: string, fileName = 'This file', opts: { registry?: Pick<Registry, 'get'>; notes?: string[] } = {}): GraphDoc {
  if (text.length > OPEN_FILE_MAX_BYTES) throw new Error(`"${fileName}" is too large to open.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`"${fileName}" is not valid JSON.`);
  }
  try {
    const graph = parseGraph(safeClone(parsed, { keys: 0, notes: [], limits: OPEN_LIMITS }));
    const cleaned = { ...graph, nodes: cleanCatches(graph.nodes, 0) };
    // A loop the editor would refuse (only a hand-made file has one) is cut: the fewest wires, and the open notes say so. Needs the node
    // definitions (which wires are legal feedback), so only where the caller gave a registry.
    if (!opts.registry) return cleaned;
    const fixed = withoutIllegalCycles(cleaned, opts.registry);
    if (fixed.removed) opts.notes?.push(loopNote(fixed.removed));
    return fixed.graph;
  } catch (err) {
    if (err instanceof ShareError) throw new Error(`"${fileName}" is too large or too tangled to open safely.`);
    throw err;
  }
}

/**
 * Freeze into Points keeps its live catches as a list of stored-media names (`catches`) and the time of the last press (`catchTick`).
 * A file may carry the list (the user's own project keeps its catches), but a press never comes from a file: `catchTick` is cleared, so
 * opening a project never catches anything, and the list is cut down to well-formed names (a name that matches no stored media shows nothing).
 */
function cleanCatches(nodes: GraphDoc['nodes'], depth: number): GraphDoc['nodes'] {
  return nodes.map((n) => {
    if (!n || typeof n !== 'object') return n;
    if (n.type === 'freeze-to-points' && n.params && ('catches' in n.params || 'catchTick' in n.params)) {
      const { catchTick: _tick, catches, ...rest } = n.params;
      return { ...n, params: { ...rest, ...('catches' in n.params ? { catches: catchesOf(catches) } : {}) } };
    }
    if (n.type === GROUP_TYPE && depth < GROUP_MAX_DEPTH && n.params && Array.isArray((n.params as { nodes?: unknown }).nodes)) {
      try {
        return { ...n, params: { ...n.params, nodes: cleanCatches(groupData(n).nodes, depth + 1) } };
      } catch {
        return n; // a damaged group is reported by the loader, not here
      }
    }
    return n;
  });
}

/** `Edge.convert` is a way id from the wiring rulebook: only a short plain id is kept, anything else is dropped (the wire then uses the default). */
const WAY_ID = /^[a-z0-9-]{1,40}$/;
function cleanEdgeConvert<E>(e: E): E {
  if (!e || typeof e !== 'object' || !('convert' in e)) return e;
  const { convert, ...rest } = e as E & { convert?: unknown };
  return (typeof convert === 'string' && WAY_ID.test(convert) ? { ...rest, convert } : rest) as E;
}

/** Normalise and sanity-check a parsed document. Throws a readable error when it is not an RSMPS v2 graph. */
export function parseGraph(raw: unknown): GraphDoc {
  if (!raw || typeof raw !== 'object') throw new Error('This file is not an RSMPS project.');
  const doc = raw as Partial<GraphDoc>;
  if (doc.schema !== 'rsmps/graph') throw new Error('This file is not an RSMPS project (missing "rsmps/graph" schema).');
  if (doc.version !== 2) throw new Error(`Unsupported project version ${String(doc.version)}; this app reads version 2.`);
  if (!Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) throw new Error('The project file is damaged (nodes or wires missing).');
  if (doc.nodes.length > SHARE_LIMITS.maxNodes) throw new Error(`This project has too many nodes (${doc.nodes.length}; the limit is ${SHARE_LIMITS.maxNodes}).`);
  if (doc.edges.length > SHARE_LIMITS.maxEdges) throw new Error('This project has too many wires.');
  // files come from strangers: edition is a small whole number and madeWith a short plain tag, anything else is dropped
  const edition = typeof doc.edition === 'number' && Number.isInteger(doc.edition) && doc.edition >= 1 && doc.edition <= EDITION_MAX ? doc.edition : undefined;
  const madeWith = typeof doc.madeWith === 'string' && MADE_WITH_RE.test(doc.madeWith) ? doc.madeWith : undefined;
  if (edition !== undefined && edition > currentEdition()) throw new Error(`This project was made in a newer version of RSMPS (${madeWith ?? 'unknown'}). Update the app to open it.`);
  const rawProject: Partial<ProjectSettings> = doc.project && typeof doc.project === 'object' ? doc.project : {};
  return {
    schema: 'rsmps/graph',
    version: 2,
    ...(edition !== undefined ? { edition } : {}),
    ...(madeWith !== undefined ? { madeWith } : {}),
    name: typeof doc.name === 'string' ? doc.name : 'Untitled',
    // numbers are kept to a sane range (a file cannot ask for a 1e9-pixel picture or NaN frames); other settings stay as saved
    project: cleanPrecision(cleanLoopLength({ ...DEFAULT_PROJECT, ...rawProject, ...clampProject(rawProject), workMode: rawProject.workMode === 'live' || rawProject.workMode === 'render' ? rawProject.workMode : undefined }, rawProject)),
    nodes: doc.nodes,
    edges: doc.edges.map(cleanEdgeConvert),
    frames: Array.isArray(doc.frames) ? doc.frames : [],
    ...(parseProjectPlugins(doc.plugins).length ? { plugins: parseProjectPlugins(doc.plugins) } : {}),
    ...(doc.kind === 'game' ? { kind: 'game' as const } : {}),
    ...(doc.media && typeof doc.media === 'object' && Array.isArray(doc.media.bins) ? { media: doc.media } : {}),
    ...(parseMidiMap(doc.midiMap)?.mappings.length ? { midiMap: parseMidiMap(doc.midiMap)! } : {}),
    ...(parseFaders(doc.faders).length ? { faders: parseFaders(doc.faders) } : {}),
    ...(doc.whatsNew && typeof doc.whatsNew === 'object' && Array.isArray(doc.whatsNew.tries) ? { whatsNew: doc.whatsNew } : {}),
  };
}

export class ProjectStoreImpl implements ProjectStore {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private session = new ProjectSession({
    get: (k) => idbGet('projects', k),
    put: (k, v) => idbPut('projects', k, v),
    delete: (k) => idbDelete('projects', k),
  });
  private thumbUrls = new Map<string, string>();
  private backups = new BackupStore({
    get: (k) => idbGet('projects', k),
    put: (k, v) => idbPut('projects', k, v),
    delete: (k) => idbDelete('projects', k),
  });
  /** Where the files of a project saved with media go (set by createIo). */
  media: import('./project-package').PackageLibrary | null = null;
  /** Files the last opened package did not bring. */
  lastOpenMissing = 0;
  /** Problems found in the last opened file (unknown node types, bad wires). The nodes are kept. */
  lastOpenProblems: { nodeId?: string; message: string }[] = [];

  /** Called when a project is dropped for good (see ProjectSession.onPurge). */
  set onPurge(fn: ((id: string, kind: "graph" | "scan" | "game") => void) | null) {
    this.session.onPurge = fn;
  }

  constructor(private registry: Registry) {
    this.backups.onStored = (project, entry) => mirrorBackup(project, entry);
    if (typeof window !== 'undefined') {
      const flush = () => void this.flush();
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
      });
    }
  }

  /* ------------------------- session (open projects) ------------------------- */

  private pending = new Map<string, { graph: GraphDoc; thumbnail?: Blob }>();
  /** Pending autosave of "whatever project is active" (legacy API); resolved at flush time. */
  private pendingActive: GraphDoc | null = null;

  listOpen(): Promise<OpenProject[]> {
    return this.session.listOpen();
  }
  listClosed(): Promise<OpenProject[]> {
    return this.session.listClosed();
  }
  activeId(): Promise<string | null> {
    return this.session.activeId();
  }
  setActive(id: string): Promise<void> {
    return this.session.setActive(id);
  }
  loadProject(id: string): Promise<GraphDoc | null> {
    return this.session.loadProject(id).then((g) => (g ? parseGraph(g) : null));
  }
  markSaved(id: string): Promise<void> {
    return this.session.markSaved(id);
  }
  async createProject(graph: GraphDoc, name?: string, kind: 'graph' | 'game' = 'graph'): Promise<OpenProject> {
    await this.flush();
    return this.session.createProject(graph, name, kind);
  }
  async closeProject(id: string): Promise<string | null> {
    await this.flush(); // keep the latest edits in the recently-closed copy
    return this.session.closeProject(id);
  }
  reopen(id: string): Promise<OpenProject | null> {
    return this.session.reopen(id);
  }
  async renameProject(id: string, name: string): Promise<void> {
    await this.flush();
    await this.session.renameProject(id, name);
  }
  reorderOpen(ids: string[]): Promise<void> {
    return this.session.reorderOpen(ids);
  }
  async duplicateProject(id: string): Promise<OpenProject | null> {
    await this.flush();
    return this.session.duplicateProject(id);
  }

  async createScanProject(name?: string): Promise<OpenProject> {
    await this.flush();
    return this.session.createScanProject(name);
  }
  loadScanSession(id: string): Promise<ScanSession | null> {
    return this.session.loadScanSession(id) as Promise<ScanSession | null>;
  }
  /** Debounced like saveProject. The thumbnail is the first photo, downscaled (made once per first photo). */
  saveScanSession(id: string, session: ScanSession): void {
    this.pendingScan.set(id, session);
    this.schedule();
  }
  private pendingScan = new Map<string, ScanSession>();
  private thumbOf = new Map<string, Blob>();

  /** Debounced (~400 ms). Updates the project's body, name, time and thumbnail only. */
  saveProject(id: string, graph: GraphDoc, thumbnail?: Blob): void {
    const prev = this.pending.get(id);
    this.pending.set(id, { graph, thumbnail: thumbnail ?? prev?.thumbnail });
    this.schedule();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), AUTOSAVE_DELAY_MS);
  }

  /** Write every pending save now. Await it before switching projects. */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const jobs = [...this.pending];
    this.pending.clear();
    const scans = [...this.pendingScan];
    this.pendingScan.clear();
    const legacy = this.pendingActive;
    this.pendingActive = null;
    this.writing = this.writing.then(async () => {
      try {
        for (const [id, p] of jobs) await this.session.saveProject(id, stampSave(withPluginRefs(p.graph)), p.thumbnail);
        for (const [id, s] of scans) {
          const first = s.photos[0]?.blob;
          let thumb: Blob | undefined;
          if (first && this.thumbOf.get(id) !== first) {
            thumb = (await photoThumbnail(first)) ?? undefined;
            this.thumbOf.set(id, first);
          }
          await this.session.saveScanSession(id, s, thumb);
        }
        if (legacy) {
          const id = await this.session.activeId();
          if (id) await this.session.saveProject(id, stampSave(withPluginRefs(legacy)));
          else await this.session.createProject(stampSave(withPluginRefs(legacy)));
        }
      } catch (err) {
        console.warn('Autosave failed:', errorMessage(err));
      }
    });
    return this.writing;
  }

  /* -------------------------------- autosave (legacy wrappers) ------------------- */

  async loadAutosave(): Promise<GraphDoc | null> {
    try {
      const id = await this.session.activeId();
      return id ? await this.loadProject(id) : null;
    } catch (err) {
      console.warn('Could not load the autosave:', err);
      return null;
    }
  }

  /** Saves into the active project (creating one if the session is empty). */
  autosave(graph: GraphDoc): void {
    this.pendingActive = graph;
    this.schedule();
  }

  /* ---------------------------------- files --------------------------------- */

  async saveToFile(graph: GraphDoc): Promise<void> {
    const text = JSON.stringify(stampSave(withPluginRefs(graph)), null, 2);
    const blob = new Blob([text], { type: 'application/json' });
    const suggested = `${safeName(graph.name)}.rsmps.json`;
    const w = window as unknown as {
      showSaveFilePicker?: (o: unknown) => Promise<{ createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }>;
    };
    if (typeof w.showSaveFilePicker === 'function') {
      try {
        const handle = await w.showSaveFilePicker({ suggestedName: suggested, types: FILE_TYPES });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return;
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return; // user cancelled
        console.warn('File System Access save failed, falling back to a download:', err);
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = suggested;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  async openFromFile(): Promise<GraphDoc | null> {
    const w = window as unknown as {
      showOpenFilePicker?: (o: unknown) => Promise<{ getFile(): Promise<File> }[]>;
    };
    let file: File | null = null;
    if (typeof w.showOpenFilePicker === 'function') {
      try {
        const [handle] = await w.showOpenFilePicker({ types: OPEN_TYPES, multiple: false });
        file = await handle.getFile();
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return null;
        console.warn('File System Access open failed, falling back to a file input:', err);
        file = await pickWithInput();
      }
    } else file = await pickWithInput();
    if (!file) return null;
    const notes: string[] = [];
    const zip = /\.zip$/i.test(file.name);
    const tooLarge = () => new Error(`"${file.name}" is too large to open (${Math.round(file.size / 1024 / 1024)} MB).`);
    let graph: GraphDoc;
    this.lastOpenMissing = 0;
    if (zip && this.media) {
      const { importProjectPackage, PACKAGE_MAX_BYTES } = await import('./project-package');
      if (file.size > PACKAGE_MAX_BYTES) throw tooLarge();
      const got = await importProjectPackage(new Uint8Array(await file.arrayBuffer()), this.media, this.registry, file.name, notes);
      graph = got.graph;
      this.lastOpenMissing = got.missing;
    } else {
      if (file.size > OPEN_FILE_MAX_BYTES) throw tooLarge();
      graph = parseProjectText(await file.text(), file.name, { registry: this.registry, notes });
    }
    this.lastOpenProblems = [...validateGraph(graph, this.registry), ...notes.map((message) => ({ message }))];
    if (this.lastOpenProblems.length) {
      // Unknown node types stay in the graph (a plugin may be missing); the player reports them per node.
      console.warn(`"${file.name}" opened with ${this.lastOpenProblems.length} problem(s):`, this.lastOpenProblems);
    }
    return graph;
  }

  /* -------------------------------- backups -------------------------------- */

  async recordBackup(projectId: string, graph: GraphDoc): Promise<boolean> {
    try {
      return await this.backups.record(projectId, graph);
    } catch (err) {
      console.warn('Backup failed:', errorMessage(err));
      return false;
    }
  }
  listBackups(projectId: string): Promise<BackupInfo[]> {
    return this.backups.list(projectId);
  }
  async loadBackup(projectId: string, backupId: string): Promise<GraphDoc | null> {
    const g = await this.backups.get(projectId, backupId);
    return g ? parseGraph(structuredClone(g)) : null;
  }

  /* --------------------------------- presets -------------------------------- */

  private builtins(): { id: string; name: string; graph: GraphDoc }[] {
    const out: { id: string; name: string; graph: GraphDoc }[] = [];
    for (const [path, raw] of Object.entries(builtinModules).sort(([a], [b]) => a.localeCompare(b))) {
      try {
        const graph = parseGraph(raw);
        const stem = path.replace(/^.*\//, '').replace(/\.json$/, '');
        out.push({ id: `builtin:${stem}`, name: graph.name && graph.name !== 'Untitled' ? graph.name : stem.replace(/[-_]+/g, ' '), graph });
      } catch (err) {
        console.warn(`Built-in preset ${path} is invalid:`, errorMessage(err));
      }
    }
    return out;
  }

  async listPresets(): Promise<{ id: string; name: string; builtin: boolean; thumbnail?: string }[]> {
    const list: { id: string; name: string; builtin: boolean; thumbnail?: string }[] = this.builtins().map((b) => ({ id: b.id, name: b.name, builtin: true }));
    try {
      const stored = await idbAll<StoredPreset>('presets');
      stored.sort((a, b) => a.created - b.created);
      for (const p of stored) if (!p.id.startsWith('node:')) list.push({ id: p.id, name: p.name, builtin: false, thumbnail: this.thumbUrl(p) }); // node: = saved group nodes (io/node-presets.ts)
    } catch (err) {
      console.warn('Could not list presets:', err);
    }
    return list;
  }

  private thumbUrl(p: StoredPreset): string | undefined {
    if (!p.thumbnail) return undefined;
    let url = this.thumbUrls.get(p.id);
    if (!url) {
      url = URL.createObjectURL(p.thumbnail);
      this.thumbUrls.set(p.id, url);
    }
    return url;
  }

  async loadPreset(id: string): Promise<GraphDoc | null> {
    if (id.startsWith('builtin:')) {
      const b = this.builtins().find((x) => x.id === id);
      return b ? structuredClone(b.graph) : null;
    }
    const p = await idbGet<StoredPreset>('presets', id);
    return p ? parseGraph(structuredClone(p.graph)) : null;
  }

  async savePreset(name: string, graph: GraphDoc, thumbnail?: Blob): Promise<void> {
    const id = uniqueId('preset');
    const record: StoredPreset = { id, name: name.trim() || 'Preset', graph: this.stripMedia(graph, name), thumbnail, created: Date.now() };
    await idbPut('presets', id, record);
  }

  async deletePreset(id: string): Promise<void> {
    if (id.startsWith('builtin:')) return;
    const url = this.thumbUrls.get(id);
    if (url) URL.revokeObjectURL(url);
    this.thumbUrls.delete(id);
    await idbDelete('presets', id);
  }

  /** Presets carry no media: every `assets` param is emptied (asset ids mean nothing in another session). */
  private stripMedia(graph: GraphDoc, name: string): GraphDoc {
    const copy = structuredClone(graph);
    copy.name = name.trim() || copy.name;
    for (const n of copy.nodes) {
      const def = this.registry.get(n.type);
      if (!def) continue;
      for (const [key, p] of Object.entries(def.params)) {
        if ((p as { type: string }).type === 'assets') n.params[key] = [];
      }
    }
    return copy;
  }
}

/** First photo, shrunk to a small WebP for the tab. */
async function photoThumbnail(blob: Blob): Promise<Blob | null> {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 160 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k));
    const h = Math.max(1, Math.round(bmp.height * k));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
  } catch {
    return null;
  }
}

function safeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return (name || 'project').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'project';
}

function pickWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.rsmps.json,application/json,.zip,application/zip';
    input.style.display = 'none';
    const done = (file: File | null) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => done(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

/** `precision` is 'high' or absent: the raw file's value was spread in above, so anything else (a stranger's file) is dropped here. */
function cleanPrecision(project: ProjectSettings): ProjectSettings {
  if (project.precision === 'high' || project.precision === undefined) return project;
  const { precision: _drop, ...rest } = project;
  return rest;
}

/** `loopLength` only survives when `clampProject` accepted it (a bad number is dropped). */
function cleanLoopLength(project: ProjectSettings, raw: Partial<ProjectSettings>): ProjectSettings {
  if (raw.loopLength === undefined) return project;
  const kept = clampProject(raw).loopLength;
  const { loopLength: _drop, ...rest } = project;
  return kept === undefined ? rest : { ...rest, loopLength: kept };
}
